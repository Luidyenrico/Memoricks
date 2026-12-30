import { test, expect, type APIRequestContext } from "@playwright/test";
import type { Card, CardTemplate, StudyGroup } from "../src/lib/api";

const BASE = "http://127.0.0.1:8100";

async function setupReview(request: APIRequestContext) {
  const presets = await (await request.get(BASE + "/templates")).json();
  const template: CardTemplate = presets.find((item: { id: string }) => item.id === "python").template;
  const groupResponse = await request.post(BASE + "/study-groups", {
    data: { title: "Conceitos " + crypto.randomUUID().slice(0, 8), description: "", context: "", template },
  });
  expect(groupResponse.status()).toBe(201);
  const group = await groupResponse.json() as StudyGroup;
  const cardResponse = await request.post(BASE + `/study-groups/${group.id}/cards`, {
    data: {
      text: "Conceito para revisar",
      values: Object.fromEntries(template.fields.map((field) => [field.id, field.side === "front" ? "Qual é o conceito?" : "Uma explicação clara do conceito."])),
      template_version: group.template_version,
      source: "manual",
    },
  });
  expect(cardResponse.status()).toBe(201);
  const card = await cardResponse.json() as Card;
  return { group, card };
}

test("flat library starts a review and returns to the library", async ({page,request})=>{
 const {group}=await setupReview(request);
 await page.goto("/themes");
 const row=page.locator(".direct-group").filter({has:page.locator(`a[href="/study-groups/${group.id}"]`)});
 await row.getByRole("link",{name:"Revisar 1",exact:true}).click();
 await expect(page.getByRole("navigation",{name:"Navegação principal"})).toHaveCount(0);
 await page.getByRole("button",{name:"Virar card para ver a resposta",exact:true}).click();
 await page.getByRole("button",{name:"Médio (1h)",exact:true}).click();
 await page.getByRole("link",{name:"Voltar a Meus grupos",exact:true}).click();
 await expect(page).toHaveURL("/themes");
 await expect(row.getByRole("link",{name:"Praticar",exact:true})).toBeVisible();
});

test("practice is available when a group's review is up to date",async({page,request})=>{
 const {group,card}=await setupReview(request);
 await request.post(BASE+`/cards/${card.id}/review`,{data:{action:"medium",version:card.version}});
 await page.goto(`/study-groups/${group.id}`);
 await page.getByRole("link",{name:"Praticar cards",exact:true}).click();
 await expect(page).toHaveURL(`/review/${group.id}?from=study-group&all=1`);
 await expect(page.getByRole("button",{name:"Virar card para ver a resposta",exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Sair da revisão",exact:true}).click();
 await expect(page).toHaveURL(`/study-groups/${group.id}`);
});

test("direct review returns to its group and mobile ratings remain visible",async({page,request})=>{
 const {group}=await setupReview(request);
 await page.setViewportSize({width:390,height:844});
 await page.goto(`/review/${group.id}`);
 const easy=page.getByRole("button",{name:"Fácil (1d)",exact:true});
 await expect(easy).toBeInViewport();
 const box=await easy.boundingBox();
 expect(844-box!.y-box!.height).toBeGreaterThanOrEqual(24);
 await page.getByRole("button",{name:"Sair da revisão",exact:true}).click();
 await expect(page).toHaveURL(`/study-groups/${group.id}`);
 await expect(page.getByRole("button",{name:"Abrir menu",exact:true})).toBeVisible();
});

test("opening a card consults content while the main action starts a review",async({page,request})=>{
 const {group,card}=await setupReview(request);
 await page.goto(`/study-groups/${group.id}`);
 await page.getByRole("button",{name:`Ver e editar card: ${card.text}`,exact:true}).click();
 await expect(page.getByRole("heading",{name:"Detalhes do card",exact:true})).toBeVisible();
 await page.keyboard.press("Escape");
 await page.getByRole("link",{name:"Revisar 1 card",exact:true}).click();
 await page.getByRole("button",{name:"Sair da revisão",exact:true}).click();
 await expect(page).toHaveURL(`/study-groups/${group.id}`);
});

test("learned-only groups remain accessible without an empty study action",async({page,request})=>{
 const {group,card}=await setupReview(request);
 const easy=await(await request.post(BASE+`/cards/${card.id}/review`,{data:{action:"easy",version:card.version}})).json();
 await request.post(BASE+`/cards/${card.id}/review`,{data:{action:"master",version:easy.version}});
 await page.goto(`/study-groups/${group.id}`);
 await expect(page.getByRole("link",{name:/^(Revisar|Praticar)/})).toHaveCount(0);
 await page.getByRole("link",{name:/^Aprendidos/}).click();
 await expect(page.locator(".study-row")).toContainText(card.text);
});
