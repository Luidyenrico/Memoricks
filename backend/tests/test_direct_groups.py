"""Direct study groups preserve legacy content and isolate group settings."""
from copy import deepcopy
import unittest
from sqlalchemy import select, text

import test_regressions as regression
from app import migrations, models
from app.database import SessionLocal, engine


class StudyGroupTests(unittest.TestCase):
    setUp = regression.APIRegressions.setUp
    tearDown = regression.APIRegressions.tearDown
    draft = regression.APIRegressions.draft
    create = regression.APIRegressions.create

    def test_create_with_name_only_is_ready_for_cards(self):
        response = self.client.post("/study-groups", json={"title": "  Inglês  "})
        self.assertEqual(response.status_code, 201, response.text)
        group = response.json()
        self.assertEqual(group["title"], "Inglês")
        self.assertEqual(group["stats"]["total"], 0)
        self.assertTrue(any(f["required"] and f["side"] == "front" for f in group["template"]["fields"]))
        card = self.client.post(f"/study-groups/{group['id']}/cards", json=self.draft(group)).json()
        self.assertEqual(card["subgroup_id"], group["id"])
        self.assertEqual(self.client.get(f"/study-groups/{group['id']}").json()["stats"]["total"], 1)

    def test_legacy_cards_context_templates_and_progress_are_preserved(self):
        card = self.create()
        card = self.client.post(f"/cards/{card['id']}/review", json={"action": "easy", "version": card["version"]}).json()
        group = self.client.get(f"/study-groups/{self.python['id']}").json()
        self.assertIn(self.group["context"], group["context"])
        self.assertIn(self.python["context"], group["context"])
        stored = self.client.get(f"/subgroups/{group['id']}/cards").json()["items"][0]
        self.assertEqual(stored, card)
        listed = self.client.get("/study-groups").json()
        self.assertIn("Python", [row["title"] for row in listed])
        self.assertNotIn("Tecnologia", [row["title"] for row in listed])

    def test_editing_inherited_context_does_not_change_sibling_or_progress(self):
        card = self.create()
        group = self.client.get(f"/study-groups/{self.python['id']}").json()
        sibling = self.client.get(f"/study-groups/{self.ai['id']}").json()
        payload = {key: deepcopy(group[key]) for key in ("title", "description", "context", "template", "version", "parent_version")}
        payload.update(title="Python básico", context="Use exemplos curtos.")
        response = self.client.put(f"/study-groups/{group['id']}", json=payload)
        self.assertEqual(response.status_code, 200, response.text)
        updated = response.json()
        self.assertEqual(updated["context"], payload["context"])
        self.assertEqual(self.client.get(f"/study-groups/{self.ai['id']}").json(), sibling)
        self.assertEqual(self.client.get(f"/subgroups/{group['id']}/cards").json()["items"][0], card)
        self.assertEqual(self.client.put(f"/study-groups/{group['id']}", json=payload).status_code, 409)

    def test_direct_statistics_filter_the_actual_card_group(self):
        self.create()
        data = self.client.get(f"/study-statistics?group_id={self.python['id']}&days=7").json()
        self.assertEqual(data["summary"]["total"], 1)
        self.assertEqual([row["id"] for row in data["distribution"]], [self.python["id"]])
        self.assertTrue(all("subgroups" not in row for row in data["groups"]))
        self.assertEqual(self.client.get("/study-statistics?group_id=99999").status_code, 404)

    def test_empty_legacy_parent_is_preserved_once(self):
        parent = self.client.post("/groups", json={"title": "Meu grupo vazio", "context": "Preferência antiga"}).json()
        with engine.begin() as connection:
            connection.execute(text("DELETE FROM schema_migrations WHERE name='direct_study_groups_v1'"))
        migrations.initialize_direct_groups()
        migrations.initialize_direct_groups()
        groups = [row for row in self.client.get("/study-groups").json() if row["title"] == parent["title"]]
        self.assertEqual(len(groups), 1)
        self.assertEqual(groups[0]["title"], parent["title"])
        self.assertEqual(groups[0]["context"], parent["context"])

    def test_delete_refuses_group_with_cards(self):
        self.create()
        group = self.client.get(f"/study-groups/{self.python['id']}").json()
        self.assertEqual(self.client.delete(f"/study-groups/{group['id']}?version={group['version']}").status_code, 409)

    def test_tenant_cannot_read_or_change_other_accounts_groups(self):
        # Exercise the same owner filtering used by the authenticated dependency.
        from app.database import get_db, get_write_db
        from app.main import app
        with SessionLocal.begin() as db:
            owner = models.User(email="isolated-study@example.com")
            db.add(owner)
            db.flush()
            owner_id = owner.id
        def owned_db():
            with SessionLocal() as db:
                db.info["user_id"] = owner_id
                yield db
        app.dependency_overrides[get_db] = owned_db
        app.dependency_overrides[get_write_db] = owned_db
        try:
            self.assertEqual(self.client.get("/study-groups").json(), [])
            self.assertEqual(self.client.get(f"/study-groups/{self.python['id']}").status_code, 404)
            self.assertEqual(self.client.get(f"/study-groups/{self.python['id']}/cards").status_code, 404)
            self.assertEqual(self.client.get("/study-statistics").json()["groups"], [])
            created = self.client.post("/study-groups", json={"title": "Só meu"}).json()
            self.assertEqual([row["id"] for row in self.client.get("/study-groups").json()], [created["id"]])
            self.assertEqual([row["id"] for row in self.client.get("/study-statistics").json()["groups"]], [created["id"]])
            self.assertEqual(self.client.delete(f"/study-groups/{self.python['id']}?version=1").status_code, 404)
        finally:
            app.dependency_overrides.clear()
