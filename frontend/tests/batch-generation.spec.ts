import { expect, test, type APIRequestContext } from "@playwright/test";
import type { StudyGroup } from "../src/lib/api";

const BASE = "http://127.0.0.1:8100";

test("an incomplete saved queue can be refreshed without losing edited entries", async ({ page, request }) => {
  const group = await (await request.post(BASE + "/study-groups", { data: { title: "Python " + crypto.randomUUID() } })).json();
  await page.addInitScript(id => sessionStorage.setItem(`memoricks-batch-v1-${id}`, JSON.stringify({
    text: "Enum\nDataclasses",
    rows: [{ id: "enum", text: "Enum", front: "O que é Enum?" }, { id: "dataclasses", text: "Dataclasses" }],
  })), group.id);
  await page.goto(`/study-groups/${group.id}`);
  await page.getByRole("button", { name: "+ Criar primeiro card", exact: true }).click();
  await page.getByRole("button", { name: "Criar vários cards com IA", exact: true }).click();
  await expect(page.getByRole("button", { name: "Atualizar fila", exact: true })).toBeVisible({ timeout: 3000 });
  await page.getByRole("button", { name: "Atualizar fila", exact: true }).click();
  await page.locator("summary").filter({ hasText: "Card 1" }).click();
  await expect(page.getByLabel("Texto da frente do card 1")).toHaveValue("O que é Enum?");
  await page.getByRole("button", { name: "Gerar cards", exact: true }).click();
  await expect(page.getByText("2 de 2 cards gerados")).toBeVisible();
  await page.getByRole("button", { name: "Salvar 2 cards", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const saved = await (await request.get(BASE + `/study-groups/${group.id}/cards`)).json();
  expect(saved.items.map((card: { text: string }) => card.text).sort()).toEqual(["Dataclasses", "O que é Enum?"]);
});

test("a batch uses the group API to recover from context and template edits", async ({ page, request }) => {
  const group = await setup(request);
  const legacyRequests: string[] = [];
  page.on("request", request => {
    if (request.url().startsWith(BASE + "/subgroups/")) legacyRequests.push(request.url());
  });
  await page.goto(`/study-groups/${group.id}`);
  await page.getByRole("button", { name: "+ Criar primeiro card", exact: true }).click();
  await page.getByRole("button", { name: "Criar vários cards com IA", exact: true }).click();
  await page.getByLabel("Material de estudo").fill("Enum\nDataclasses\nDunder methods\nContext Manager");
  await page.getByRole("button", { name: "Organizar perguntas" }).click();
  await expect(page.getByText("0 de 4 cards gerados")).toBeVisible();
  const changed = await request.put(BASE + `/study-groups/${group.id}`, { data: {
    title: group.title, context: "Use exemplos de Python.", version: group.version, parent_version: group.parent_version,
  } });
  expect(changed.status()).toBe(200);
  await page.getByRole("button", { name: "Gerar cards", exact: true }).click();
  await page.getByRole("button", { name: "Atualizar fila", exact: true }).click();
  await page.getByRole("button", { name: "Gerar cards", exact: true }).click();
  await expect(page.getByText("4 de 4 cards gerados")).toBeVisible();
  const updated = await changed.json() as StudyGroup;
  const template = structuredClone(updated.template);
  template.fields.find(field => field.side === "back")!.label = "Definição";
  const newLayout = await request.patch(BASE + `/study-groups/${group.id}/template`, { data: { template, version: updated.version } });
  expect(newLayout.status()).toBe(200);
  await page.getByRole("button", { name: "Salvar 4 cards", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("O modelo mudou antes do salvamento");
  await page.getByRole("button", { name: "Atualizar fila", exact: true }).click();
  await expect(page.getByText("0 de 4 cards gerados")).toBeVisible();
  await page.getByRole("button", { name: "Gerar cards", exact: true }).click();
  await expect(page.getByText("4 de 4 cards gerados")).toBeVisible();
  await page.getByRole("button", { name: "Salvar 4 cards", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const saved = await (await request.get(BASE + `/study-groups/${group.id}/cards`)).json();
  expect(saved.total).toBe(4);
  const front = group.template.fields.find(field => field.side === "front" && field.required)!;
  expect(saved.items.map((card: { values: Record<string, string> }) => card.values[front.id]).sort()).toEqual(
    ["Context Manager", "Dataclasses", "Dunder methods", "Enum"],
  );
  expect(legacyRequests).toEqual([]);
});

async function setup(request: APIRequestContext) {
  const response = await request.post(BASE + "/study-groups", { data: {
    title: "Lote " + crypto.randomUUID(),
  } });
  expect(response.status()).toBe(201);
  return await response.json() as StudyGroup;
}
function preview(group: StudyGroup, text: string) {
  return { text, template: group.template, template_version: group.template_version, source: "ai",
    values: Object.fromEntries(group.template.fields.map(field => [field.id, field.side === "front" ? text : "Resposta e exemplo gerados."])),
  };
}

test("batch waits for quota, resumes only pending cards and retries uncertain save without duplicates", async ({ page, request }) => {
  const group = await setup(request);
  await page.clock.install();
  await page.route("**/batch-plan", route => route.fulfill({ json: {
    entries: ["Pergunta A", "Pergunta B", "Pergunta C"], common_context: "Capítulo 1",
    context_version: group.context_version,
  } }));
  const calls: string[] = [];
  let limited = false;
  await page.route("**/batch-generate", async route => {
    const { text, front_text } = route.request().postDataJSON();
    calls.push(text);
    if (text === "Pergunta B" && !limited) {
      limited = true;
      await route.fulfill({ status: 429, json: { detail: { message: "Limite", retry_after: 60 } } });
    } else await route.fulfill({ json: preview(group, front_text) });
  });
  await page.goto(`/study-groups/${group.id}`);
  await page.getByRole("button", { name: /^\+ Criar (primeiro )?card$/ }).click();
  await page.getByRole("button", { name: "Criar vários cards com IA", exact: true }).click();
  await page.getByLabel("Material de estudo").fill("Pergunta A\nPergunta B\nPergunta C");
  await page.getByRole("button", { name: "Organizar perguntas" }).click();
  await expect(page.getByText("0 de 3 cards gerados")).toBeVisible();
  await page.locator("summary").filter({ hasText: "Card 1" }).click();
  await page.getByLabel("Texto da frente do card 1").fill("Qual é a pergunta A?");
  await page.locator("summary").filter({ hasText: "Card 1" }).click();
  await page.getByRole("button", { name: "Gerar cards", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Limite da IA atingido");
  expect(calls).toEqual(["Pergunta A", "Pergunta B"]);
  await page.clock.fastForward(59_000);
  expect(calls).toHaveLength(2);
  await page.clock.fastForward(2_000);
  await expect(page.getByText("3 de 3 cards gerados")).toBeVisible();
  expect(calls).toEqual(["Pergunta A", "Pergunta B", "Pergunta B", "Pergunta C"]);
  await page.locator("summary").filter({ hasText: "Card 3" }).click();
  await page.getByRole("button", { name: "Remover card 3" }).click();
  await page.locator("summary").filter({ hasText: "Card 1" }).click();
  await page.locator("details[open]").getByLabel("Resposta *").fill("Resposta revisada pelo usuário.");
  await page.getByRole("button", { name: "Fechar e manter rascunho" }).click();
  await page.reload();
  await page.getByRole("button", { name: /^\+ Criar (primeiro )?card$/ }).click();
  await page.getByRole("button", { name: "Criar vários cards com IA", exact: true }).click();
  await expect(page.getByText("2 de 2 cards gerados")).toBeVisible();
  await page.screenshot({ path: "test-results/batch-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Salvar 2 cards" })).toBeVisible();
  await page.screenshot({ path: "test-results/batch-mobile.png" });
  await page.setViewportSize({ width: 1280, height: 720 });
  let loseResponse = true;
  await page.route("**/cards/batch", async route => {
    if (loseResponse) {
      loseResponse = false;
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await page.getByRole("button", { name: "Salvar 2 cards" }).click();
  await expect(page.getByText("A confirmação do salvamento não chegou.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Tentar salvar novamente" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const saved = await (await request.get(BASE + `/study-groups/${group.id}/cards`)).json();
  expect(saved.total).toBe(2);
  const edited = saved.items.find((card: { text: string }) => card.text === "Qual é a pergunta A?");
  const front = group.template.fields.find(field => field.side === "front" && field.required)!;
  expect(edited.values.answer).toBe("Resposta revisada pelo usuário.");
  expect(edited.values[front.id]).toBe("Qual é a pergunta A?");
});

test("batch can pause quota wait, reload and resume without regenerating completed previews", async ({ page, request }) => {
  const group = await setup(request);
  await page.clock.install();
  await page.route("**/batch-plan", route => route.fulfill({ json: {
    entries: ["Primeira", "Segunda"], common_context: "", context_version: group.context_version,
  } }));
  let secondAttempts = 0;
  const calls: string[] = [];
  await page.route("**/batch-generate", route => {
    const { text } = route.request().postDataJSON();
    calls.push(text);
    if (text === "Segunda" && secondAttempts++ === 0)
      return route.fulfill({ status: 429, json: { detail: { message: "Limite", retry_after: 120 } } });
    return route.fulfill({ json: preview(group, text) });
  });
  await page.goto(`/study-groups/${group.id}`);
  await page.getByRole("button", { name: /^\+ Criar (primeiro )?card$/ }).click();
  await page.getByRole("button", { name: "Criar vários cards com IA", exact: true }).click();
  await page.getByLabel("Material de estudo").fill("Primeira\nSegunda");
  await page.getByRole("button", { name: "Organizar perguntas" }).click();
  await page.getByRole("button", { name: "Gerar cards", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Limite da IA atingido");
  await page.getByRole("button", { name: "Pausar geração" }).click();
  await page.clock.fastForward(500);
  await page.getByRole("button", { name: "Fechar e manter rascunho" }).click();
  await page.reload();
  await page.getByRole("button", { name: /^\+ Criar (primeiro )?card$/ }).click();
  await page.getByRole("button", { name: "Criar vários cards com IA", exact: true }).click();
  await expect(page.getByText("1 de 2 cards gerados")).toBeVisible();
  await page.getByRole("button", { name: "Gerar cards restantes" }).click();
  await page.clock.fastForward(60_000);
  expect(calls).toHaveLength(2);
  await page.clock.fastForward(61_000);
  await expect(page.getByText("2 de 2 cards gerados")).toBeVisible();
  expect(calls).toEqual(["Primeira", "Segunda", "Segunda"]);
});

test("batch retries only failed cards and validates required preview fields", async ({ page, request }) => {
  const group = await setup(request);
  await page.route("**/batch-plan", route => route.fulfill({ json: {
    entries: ["Primeira", "Segunda"], common_context: "", context_version: group.context_version,
  } }));
  let attempts = 0;
  const calls: string[] = [];
  await page.route("**/batch-generate", route => {
    const { text } = route.request().postDataJSON();
    calls.push(text);
    if (text === "Primeira" && attempts++ === 0) return route.fulfill({ status: 502, json: { detail: "Falha da IA" } });
    return route.fulfill({ json: preview(group, text) });
  });
  await page.goto(`/study-groups/${group.id}`);
  await page.getByRole("button", { name: /^\+ Criar (primeiro )?card$/ }).click();
  await page.getByRole("button", { name: "Criar vários cards com IA", exact: true }).click();
  await page.getByLabel("Material de estudo").fill("Primeira\nSegunda");
  await page.getByRole("button", { name: "Organizar perguntas" }).click();
  await page.getByRole("button", { name: "Gerar cards", exact: true }).click();
  await expect(page.getByText("1 de 2 cards gerados")).toBeVisible();
  await page.getByRole("button", { name: "Gerar cards restantes" }).click();
  await expect(page.getByText("2 de 2 cards gerados")).toBeVisible();
  expect(calls).toEqual(["Primeira", "Segunda", "Primeira"]);
  await page.locator("summary").filter({ hasText: "Card 1" }).click();
  await page.locator("details[open]").getByLabel("Resposta *").fill("");
  await page.locator("summary").filter({ hasText: "Card 1" }).click();
  await page.getByRole("button", { name: "Salvar 2 cards" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Card 1: preencha o campo Resposta");
  expect((await (await request.get(BASE + `/study-groups/${group.id}/cards`)).json()).total).toBe(0);
});
