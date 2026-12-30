"""Direct group → cards interface over the existing, non-destructive storage.

Subgroup IDs remain stable so cards, drafts and old study links keep working.
Legacy parent context is included until the first edit, when it is detached
atomically so editing one study group cannot change its former siblings.
"""
from copy import deepcopy

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import crud, models, schemas
from ..database import get_db, get_write_db
from ..templates import starter_template
from .collections import propagate_styles, template_structure, _delete_versioned
from .statistics import statistics_period, total_stats, validate_days

router = APIRouter(tags=["Grupos de estudo"])


def group_data(db, item, stats=None):
    parent = crud.get_or_404(db, models.Group, item.group_id)
    return {
        **{key: getattr(item, key) for key in ("id", "title", "description", "template", "template_version", "version")},
        "stats": (stats if stats is not None else crud.stats_by_subgroup(db)).get(item.id, crud.summarize()),
        "context": crud.study_context(item, parent),
        "context_version": crud.study_context_version(item, parent),
        "color": parent.color,
        "parent_version": parent.version,
    }


@router.get("/study-groups")
def list_groups(db: Session = Depends(get_db)):
    stats = crud.stats_by_subgroup(db)
    return [group_data(db, item, stats) for item in db.scalars(
        select(models.Subgroup).order_by(models.Subgroup.title, models.Subgroup.id)
    )]


@router.post("/study-groups", status_code=201)
def create_group(payload: schemas.StudyGroupInput, db: Session = Depends(get_write_db)):
    profile = crud.get_or_create_profile(db)
    parent = models.Group(title=payload.title, user_id=db.info.get("user_id"))
    db.add(parent)
    db.flush()
    item = models.Subgroup(
        group_id=parent.id, title=payload.title, context=payload.context,
        description=payload.description,
        template=(payload.template.model_dump() if payload.template else
                  starter_template("general", "en", profile.native_language)),
    )
    db.add(item)
    crud.commit(db)
    db.refresh(item)
    return group_data(db, item)


@router.get("/study-groups/{group_id}")
def read_group(group_id: int, db: Session = Depends(get_db)):
    return group_data(db, crud.get_or_404(db, models.Subgroup, group_id))


def layout_changes(item, template):
    changes = {"template": template}
    if template_structure(template) != template_structure(item.template):
        changes["template_version"] = item.template_version + 1
    return changes


@router.put("/study-groups/{group_id}")
def edit_group(group_id: int, payload: schemas.StudyGroupUpdate,
               db: Session = Depends(get_write_db)):
    item = crud.get_or_404(db, models.Subgroup, group_id)
    parent = crud.get_or_404(db, models.Group, item.group_id)
    if item.version != payload.version or parent.version != payload.parent_version:
        raise HTTPException(409, "Este grupo mudou em outra janela. Reabra as configurações antes de salvar.")
    template = payload.template.model_dump() if payload.template else deepcopy(item.template)
    changes = {"title": payload.title, "description": payload.description,
               "context": payload.context, **layout_changes(item, template)}
    # Keep the former parent untouched: it may still provide context to siblings.
    if parent.context or parent.description or parent.title != payload.title:
        detached = models.Group(title=payload.title, color=parent.color,
                                user_id=parent.user_id, context="")
        db.add(detached)
        db.flush()
        changes["group_id"] = detached.id
    propagate_styles(db, item, template)
    crud.update_versioned(db, models.Subgroup, group_id, payload.version, changes)
    return read_group(group_id, db)


@router.patch("/study-groups/{group_id}/template")
def edit_layout(group_id: int, payload: schemas.StudyGroupTemplateUpdate,
                db: Session = Depends(get_write_db)):
    item = crud.get_or_404(db, models.Subgroup, group_id)
    if item.version != payload.version:
        raise HTTPException(409, "Este grupo mudou em outra janela. Reabra o layout antes de salvar.")
    template = payload.template.model_dump()
    changes = layout_changes(item, template)
    if template != item.template:
        propagate_styles(db, item, template)
    crud.update_versioned(db, models.Subgroup, group_id, payload.version, changes)
    return read_group(group_id, db)


@router.delete("/study-groups/{group_id}", status_code=204)
def delete_group(group_id: int, version: int = Query(ge=1),
                 db: Session = Depends(get_write_db)):
    crud.get_or_404(db, models.Subgroup, group_id)
    if db.scalar(select(models.Card.id).where(models.Card.subgroup_id == group_id).limit(1)):
        raise HTTPException(409, "Este grupo ainda contém cards. Exclua os cards primeiro.")
    _delete_versioned(db, models.Subgroup, group_id, version)
    return Response(status_code=204)


@router.get("/study-statistics")
def group_statistics(days: str = "30", group_id: int | None = Query(default=None, ge=1),
                     utc_offset_minutes: int = Query(default=0, ge=-840, le=840),
                     db: Session = Depends(get_db)):
    validate_days(days)
    stats = crud.stats_by_subgroup(db)
    groups = [
        {"id": group.id, "title": group.title, "color": color,
         "stats": stats.get(group.id, crud.summarize())}
        for group, color in db.execute(select(models.Subgroup, models.Group.color)
            .join(models.Group, models.Subgroup.group_id == models.Group.id)
            .order_by(models.Subgroup.title, models.Subgroup.id))
    ]
    selected = [group for group in groups if group_id is None or group["id"] == group_id]
    if group_id is not None and not selected:
        raise HTTPException(404, "Grupo não encontrado.")
    return {
        "summary": total_stats([group["stats"] for group in selected]),
        "groups": groups,
        "distribution": selected,
        "distribution_level": "groups",
        **statistics_period(db, days, utc_offset_minutes, [group["id"] for group in selected]),
    }
