import { test, expect, APIRequestContext, Page } from "@playwright/test";
import type { Card, CardTemplate, StudyGroup } from "../src/lib/api";

const BASE = "http://127.0.0.1:8100";
async function setup(request: APIRequestContext) {
  const presets = await (await request.get(BASE + "/templates")).json();
  const template: CardTemplate = presets.find(
    (item: { id: string }) => item.id === "python",
  ).template;
  const group: StudyGroup = await (
    await request.post(BASE + "/study-groups", {
      data: {
        title: "Python",
        description: "Do conceito à prática.",
        context: "Use Python 3.",
        template,
      },
    })
  ).json();
  return { group, template };
}
async function createCard(
  request: APIRequestContext,
  group: StudyGroup,
  title = "List comprehension",
) {
  const response = await request.post(
    BASE + `/study-groups/${group.id}/cards`,
    {
      data: {
        text: title,
        values: Object.fromEntries(
          group.template.fields.map((field) => [
            field.id,
            field.side === "front"
              ? title
              : field.format === "code"
                ? "numbers = [x * 2 for x in range(3)]"
                : "Uma forma concisa de construir listas.",
          ]),
        ),
        template_version: group.template_version,
        source: "manual",
      },
    },
  );
  expect(response.status()).toBe(201);
  return (await response.json()) as Card;
}
async function openDetails(
  page: Page,
  group: StudyGroup,
  title = "List comprehension",
) {
  await page.goto(`/study-groups/${group.id}?view=active`);
  await page.getByRole("button").filter({ hasText: title }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
}

test("library opens learned cards directly without a hierarchy", async ({ page, request }) => {
  const { group } = await setup(request);
  let card = await createCard(request, group);
  card = await (await request.post(BASE + `/cards/${card.id}/review`, {data:{action:"easy",version:card.version}})).json();
  await request.post(BASE + `/cards/${card.id}/review`, {data:{action:"master",version:card.version}});
  await page.goto("/themes");
  await page.locator(`.direct-group-content[href="/study-groups/${group.id}"]`).click();
  await page.getByRole("link", {name:/^Aprendidos/}).click();
  await expect(page).toHaveURL(`/study-groups/${group.id}?view=learned`);
  await expect(page.locator(".study-row")).toContainText("List comprehension");
  await expect(page.getByRole("button", {name:/subgrupo/i})).toHaveCount(0);
});

test("manual creation preserves code and never calls generation", async ({
  page,
  request,
}) => {
  const { group } = await setup(request);
  let generations = 0;
  page.on("request", (req) => {
    if (req.url().endsWith("/generate")) generations++;
  });
  await page.goto(`/study-groups/${group.id}`);
  await page.getByRole("button", { name: /^\+ Criar (primeiro )?card$/, exact: true }).click();
  await page.getByLabel("Pergunta ou assunto *").fill("O que é uma lista?");
  await page.getByLabel("Conceito *").fill("Uma coleção ordenada.");
  await page
    .getByLabel("Exemplo de código *")
    .fill("values = [1, 2]\nfor value in values:\n    print(value)");
  await page
    .getByLabel("Como funciona *")
    .fill("Cria a lista.\nPercorre os itens.");
  await page.getByRole("button", { name: "Salvar card", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(generations).toBe(0);
  const data = await (
    await request.get(BASE + `/study-groups/${group.id}/cards`)
  ).json();
  expect(data.total).toBe(1);
  expect(data.items[0].values.code).toContain("\n    print(value)");
  await openDetails(page, group, "O que é uma lista?");
  await expect(page.getByRole("dialog").locator("pre")).toContainText(
    "print(value)",
  );
});

test("AI saves with Enter and keeps the editor ready for the next card", async ({
  page,
  request,
}) => {
  const { group } = await setup(request);
  let generations = 0;
  await page.route(BASE + `/study-groups/${group.id}/generate`, (route) => {
    generations++;
    return (
    route.fulfill({
      json: {
        text: route.request().postDataJSON().text,
        values: Object.fromEntries(
          group.template.fields.map((field) => [
            field.id,
            field.id === "prompt"
              ? "O que é um decorator?"
              : "Resposta gerada.",
          ]),
        ),
        template: group.template,
        template_version: 1,
        source: "ai",
      },
    })
  ); });
  await page.goto(`/study-groups/${group.id}`);
  await page.getByRole("button", { name: /^\+ Criar (primeiro )?card$/, exact: true }).click();
  await page.getByRole("button", { name: "Criar com IA", exact: true }).click();
  await page
    .getByLabel("Texto da frente do card")
    .fill("Decorators");
  const input = page.getByLabel("Texto da frente do card");
  await input.press("Shift+Enter");
  expect(generations).toBe(0);
  await input.press("Enter");
  await expect(input).toHaveValue("");
  await expect(input).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Gerar prévia", exact: true })).toHaveCount(0);
  await input.fill("Generators");
  let lost = false;
  await page.route("**/cards/batch", async route => {
    if (!lost) { lost = true; await route.fetch(); await route.abort("failed"); }
    else await route.continue();
  });
  await input.press("Enter");
  await expect(page.getByRole("button", { name: "Confirmar criação", exact: true })).toBeEnabled();
  await expect(input).toHaveValue("Generators");
  await input.press("Enter");
  await expect(input).toHaveValue("");
  expect(generations).toBe(2);
  const data = await (
    await request.get(BASE + `/study-groups/${group.id}/cards`)
  ).json();
  expect(data.total).toBe(2);
  expect(data.items[0].values.answer).toBe("Resposta gerada.");
  await expect(page.getByRole("article")).toHaveCount(2);
  const mini = page.getByRole("article", { name: "Card criado: Generators", exact: true });
  await expect(mini.getByText("Resposta gerada.").first()).toBeVisible();
  await input.fill("Próximo assunto ainda não enviado");
  await page.locator(".created-cards").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/quick-cards-desktop.png" });
  await page.evaluate(() => document.documentElement.classList.add("light"));
  await page.screenshot({ path: "test-results/quick-cards-light.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await mini.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/quick-cards-mobile.png" });
  await page.setViewportSize({ width: 1280, height: 720 });
  await mini.getByRole("button", { name: "Editar card", exact: true }).click();
  await mini.getByLabel("Conceito *").fill("Conceito corrigido na miniatura.");
  await mini.getByRole("button", { name: "Salvar edição" }).click();
  await expect(mini.getByText("Conceito corrigido na miniatura.")).toBeVisible();
  await expect(input).toHaveValue("Próximo assunto ainda não enviado");
  await mini.getByRole("button", { name: "Excluir card", exact: true }).click();
  await mini.getByRole("button", { name: "Manter card" }).click();
  await expect(mini).toBeVisible();
  await mini.getByRole("button", { name: "Excluir card", exact: true }).click();
  await mini.getByRole("button", { name: "Confirmar exclusão" }).click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(input).toHaveValue("Próximo assunto ainda não enviado");
  expect((await (await request.get(BASE + `/study-groups/${group.id}/cards`)).json()).total).toBe(1);
});

test("generation failure keeps the input and allows manual completion", async ({
  page,
  request,
}) => {
  const { group } = await setup(request);
  await page.route(BASE + `/study-groups/${group.id}/generate`, (route) =>
    route.fulfill({
      status: 502,
      json: { detail: "IA indisponível. Nenhuma alteração foi salva." },
    }),
  );
  await page.goto(`/study-groups/${group.id}`);
  await page.getByRole("button", { name: /^\+ Criar (primeiro )?card$/, exact: true }).click();
  await page.getByRole("button", { name: "Criar com IA", exact: true }).click();
  await page
    .getByLabel("Texto da frente do card")
    .fill("Generators");
  await page.getByRole("button", { name: "Criar card com IA", exact: true }).click();
  await expect(page.locator(".notice[role=alert]")).toContainText(
    "IA indisponível",
  );
  await expect(
    page.getByLabel("Texto da frente do card"),
  ).toHaveValue("Generators");
  await page
    .getByRole("button", { name: "Preencher manualmente", exact: true })
    .click();
  await expect(page.getByLabel("Conceito *")).toBeVisible();
});

test("mastery only appears after Easy and a failed review never advances", async ({
  page,
  request,
}) => {
  const { group } = await setup(request);
  await createCard(request, group);
  await page.goto(`/review/${group.id}`);
  await page
    .getByRole("button", { name: "Virar card para ver a resposta", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Dominei completamente" }),
  ).toHaveCount(0);
  let attempts = 0;
  await page.route(BASE + "/cards/*/review", async (route) => {
    attempts++;
    if (attempts === 1)
      await route.fulfill({
        status: 503,
        json: { detail: "Falha ao salvar a revisão." },
      });
    else await route.continue();
  });
  await page.getByRole("button", { name: "Fácil (1d)" }).click();
  await expect(page.locator(".notice[role=alert]")).toContainText(
    "Falha ao salvar",
  );
  await expect(page.getByText("Card 1 de 1")).toBeVisible();
  await page.getByRole("button", { name: "Fácil (1d)" }).click();
  await expect(page.getByText("Você revisou 1 cards")).toBeVisible();
  await page.goto(`/review/${group.id}?all=1`);
  await page
    .getByRole("button", { name: "Virar card para ver a resposta", exact: true })
    .click();
  await page.getByRole("button", { name: "Dominei completamente" }).click();
  await expect(page.getByText("Você revisou 1 cards")).toBeVisible();
  expect(
    (await (await request.get(BASE + `/study-groups/${group.id}`)).json()).stats
      .learned,
  ).toBe(1);
});

test("template editing preserves old snapshots and explicit upgrade previews removed fields", async ({
  page,
  request,
}) => {
  const { group } = await setup(request);
  const card = await createCard(request, group);
  await page.goto(`/study-groups/${group.id}`);
  await page.getByRole("button", { name: "Layout dos cards", exact: true }).click();
  await page.getByRole("button", { name: "Verso", exact: true }).click();
  await page
    .locator(".field-editor")
    .filter({ hasText: "Conceito" })
    .locator("summary")
    .click();
  const concept = page.locator(".field-editor").first();
  await concept.getByLabel("Nome do campo", { exact: true }).fill("Definição");
  await concept
    .getByRole("combobox", { name: "Fonte", exact: true })
    .selectOption("serif");
  await concept
    .getByLabel("Cor do texto de Definição", { exact: true })
    .fill("#fbbf24");
  await page
    .locator(".field-editor")
    .filter({ hasText: "Atenção" })
    .locator("summary")
    .click();
  await page
    .locator(".field-editor")
    .filter({ hasText: "Atenção" })
    .getByRole("button", { name: "Remover campo", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Salvar layout", exact: true })
    .click();
  await expect(page.getByText("Layout salvo.", { exact: true })).toBeVisible();
  const unchanged = await (
    await request.get(BASE + `/cards/${card.id}`)
  ).json();
  const expectedTemplate = structuredClone(card.template);
  expectedTemplate.fields[1].font = "serif";
  expectedTemplate.fields[1].color = "#fbbf24";
  expect(unchanged.template).toEqual(expectedTemplate);
  expect(unchanged.values).toEqual(card.values);
  await openDetails(page, group);
  await page
    .getByRole("button", { name: "Atualizar para o modelo atual", exact: true })
    .click();
  await expect(page.getByText("Campos que sairão deste card:")).toContainText(
    "Atenção",
  );
  await page
    .getByRole("button", { name: "Salvar alterações", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const updated = await (await request.get(BASE + `/cards/${card.id}`)).json();
  expect(updated.template_version).toBe(2);
  expect(
    updated.template.fields.find(
      (field: { id: string }) => field.id === "answer",
    ).font,
  ).toBe("serif");
  expect(updated.created_at).toBe(card.created_at);
});

test("new group opens cards immediately without configuration",async({page})=>{
 await page.goto("/themes");
 await page.getByRole("button",{name:"+ Novo grupo",exact:true}).click();
 await page.getByLabel("Nome do grupo",{exact:true}).fill("Sistema Solar "+crypto.randomUUID());
 await page.getByRole("button",{name:"Criar grupo",exact:true}).click();
 await expect(page).toHaveURL(/study-groups\/\d+$/);
 await expect(page.getByRole("dialog")).toHaveCount(0);
 await expect(page.getByRole("button",{name:"+ Criar primeiro card",exact:true})).toBeVisible();
});

test("modal keyboard focus restores after closing and failed save retains draft", async ({
  page,
  request,
}) => {
  const { group } = await setup(request);
  const card = await createCard(request, group);
  await openDetails(page, group);
  await page.getByRole("button", { name: "Editar card", exact: true }).click();
  await page.getByLabel("Conceito *").fill("Minha edição importante.");
  await page.route(BASE + `/cards/${card.id}`, (route) =>
    route.fulfill({
      status: 409,
      json: { detail: "O card foi alterado em outra janela." },
    }),
  );
  await page
    .getByRole("button", { name: "Salvar alterações", exact: true })
    .click();
  await expect(page.locator(".notice[role=alert]")).toContainText(
    "outra janela",
  );
  await expect(page.getByLabel("Conceito *")).toHaveValue(
    "Minha edição importante.",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("mobile layouts, code overflow, and light theme remain usable", async ({
  page,
  request,
}) => {
  const { group } = await setup(request);
  await createCard(request, group);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/study-groups/${group.id}`);
  await expect(
    page.getByRole("heading", { name: "Python", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Ativar tema claro", exact: true })
    .click();
  await expect(page.locator("html")).toHaveClass(/light/);
  await openDetails(page, group);
  await expect(page.getByRole("dialog").locator("pre")).toBeVisible();
  expect(
    await page
      .getByRole("dialog")
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/mobile-card.png",
    fullPage: true,
  });
});

test("desktop overview has no console errors and handles connection failure", async ({
  page,
  request,
}) => {
  const { group } = await setup(request);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`/study-groups/${group.id}`);
  await expect(
    page.getByRole("heading", { name: "Python", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/desktop-overview.png",
    fullPage: true,
  });
  expect(errors).toEqual([]);
  await page.route(BASE + "/study-groups", (route) => route.abort());
  await page.goto("/");
  await expect(page.locator(".notice[role=alert]")).toContainText(
    "Não foi possível conectar",
  );
  await expect(
    page.getByRole("button", { name: "Tentar novamente", exact: true }),
  ).toBeVisible();
});

test("closing group settings preserves the existing saved preferences",async({page,request})=>{
 const {group}=await setup(request);
 const before=await(await request.get(BASE+`/study-groups/${group.id}`)).json();
 await page.goto(`/study-groups/${group.id}`);
 await page.getByRole("button",{name:"Configurar grupo",exact:true}).click();
 await page.getByLabel("Como a IA deve explicar").fill("Alteração ainda não salva");
 await page.keyboard.press("Escape");
 await page.getByRole("button",{name:"Configurar grupo",exact:true}).click();
 await expect(page.getByLabel("Como a IA deve explicar")).toHaveValue(before.context);
 expect(await(await request.get(BASE+`/study-groups/${group.id}`)).json()).toEqual(before);
});

test("home shortcuts open focused review and exiting keeps saved responses", async ({
  page,
  request,
}) => {
  const { group } = await setup(request);
  const cards = [];
  for (let i = 0; i < 4; i++)
    cards.push(await createCard(request, group, "Revisão rápida " + i));
  await page.goto("/");
  const shortcut = page
    .locator(".shortcut-card")
    .filter({
      has: page.getByRole("link", { name: "Revisar Python", exact: true }),
    })
    .filter({ hasText: "4 cards" });
  await shortcut
    .getByRole("link", { name: "Revisar Python", exact: true })
    .click();
  await expect(page).toHaveURL(
    new RegExp("/review/" + group.id + "\\?from=home"),
  );
  await expect(
    page.getByRole("navigation", { name: "Navegação principal" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("navigation", { name: "Navegação do subgrupo" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Virar card para ver a resposta", exact: true })
    .click();
  await page.route(BASE + "/cards/*/review", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.continue();
  });
  await page.getByRole("button", { name: "Fácil (1d)", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Sair da revisão", exact: true }),
  ).toBeDisabled();
  await expect(page.getByText("Card 2 de 4", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Sair da revisão", exact: true })
    .click();
  await expect(page).toHaveURL("/");
  const result = await (
    await request.get(BASE + `/study-groups/${group.id}/cards?status=pending`)
  ).json();
  expect(result.total).toBe(3);
  const original = await (
    await request.get(BASE + `/cards/${cards[0].id}`)
  ).json();
  expect(original.difficulty_level).toBe("Easy");
});

test("long review content scrolls inside the card without moving the ratings", async ({
  page,
  request,
}) => {
  const { group } = await setup(request);
  const values = Object.fromEntries(
    group.template.fields.map((field) => [
      field.id,
      field.side === "front"
        ? "Uma pergunta curta"
        : field.id === "code"
          ? Array.from({ length: 42 }, (_, i) => `print("linha ${i}")`).join(
              "\n",
            )
          : field.id === "answer"
            ? "Explicação detalhada. ".repeat(65) + "Fim da explicação."
            : "Conteúdo complementar.",
    ]),
  );
  const response = await request.post(
    BASE + `/study-groups/${group.id}/cards`,
    {
      data: {
        text: "Card longo",
        values,
        template_version: 1,
        source: "manual",
      },
    },
  );
  expect(response.status()).toBe(201);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/review/${group.id}`);
  await page
    .getByRole("button", { name: "Virar card para ver a resposta", exact: true })
    .click();
  const rating = page.getByRole("button", { name: "Fácil (1d)", exact: true });
  const initial = await rating.boundingBox();
  const reader = page.locator(".review-pages");
  const collected = (await page.locator(
    ".review-page-content p, .review-page-content code, .review-page-content li",
  ).allTextContents()).join("");
  await reader.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  expect(await reader.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(page.locator(".review-page-content code")).toBeInViewport();
  expect((await rating.boundingBox())!.y).toBeCloseTo(initial!.y, 0);
  const expected = group.template.fields
    .filter((field) => field.side === "back")
    .map((field) => values[field.id])
    .join("");
  expect(collected.replace(/\s/g, "")).toBe(expected.replace(/\s/g, ""));
  expect(
    await page.evaluate(
      () => document.documentElement.scrollHeight <= window.innerHeight,
    ),
  ).toBe(true);
  await page.screenshot({ path: "test-results/review-mobile.png" });
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(rating).toBeInViewport();
  await expect(
    page.getByRole("button", { name: "Sair da revisão", exact: true }),
  ).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollHeight <= window.innerHeight,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: "test-results/review-desktop.png" });
});

test("review flips by card and keyboard and advances only after rating", async ({
  page,
  request,
}) => {
  const { group } = await setup(request);
  await createCard(request, group);
  await page.goto(`/review/${group.id}`);
  const front = page.getByRole("button", {
    name: "Virar card para ver a resposta",
    exact: true,
  });
  await expect(front).toBeVisible();
  const text = page.locator(".review-page-content p").first();
  await expect(text).toBeVisible();
  expect(
    await text.evaluate((element) => getComputedStyle(element).textAlign),
  ).toBe("center");
  expect(
    await text.evaluate((element) =>
      parseFloat(getComputedStyle(element).fontSize),
    ),
  ).toBeGreaterThan(26);
  await front.click();
  const back = page.getByRole("button", {
    name: "Virar card para ver a pergunta",
    exact: true,
  });
  await expect(back).toBeVisible();
  await back.press("Enter");
  await expect(front).toBeFocused();
  await front.press("Space");
  await expect(back).toBeFocused();
  await back.click();
  await expect(front).toBeVisible();
  const easy = page.getByRole("button", { name: "Fácil (1d)", exact: true });
  await expect(easy).toBeDisabled();
  await front.click();
  await expect(back).toBeVisible();
  await expect(page.getByRole("button", { name: /Anterior|Próxima|Pular|Voltar à pergunta|Mostrar resposta|Revelar Explicação/ })).toHaveCount(0);
  await expect(page.getByText("Cada resposta é salva na hora")).toHaveCount(0);
  await easy.click();
  await expect(page.getByText("Mais um passo no seu aprendizado.")).toBeVisible();
});
