"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { api, ApiError, BatchContext, CardDraft, Preview, StudyGroup } from "@/lib/api";
import Modal from "./Modal";
import { CardContent, CardFields } from "./CardContent";
import { ErrorMessage } from "./StudyUI";
import "./batch-cards.css";

type Row = { id: string; text: string; front?: string; preview?: Preview; error?: string };
type Draft = {
  text: string;
  plan?: BatchContext;
  rows: Row[];
  retryAt?: number;
  saving?: { id: string; cards: CardDraft[] };
};

const contextVersionPattern = /^[1-9]\d*:[1-9]\d*$/;

function restoreDraft(storageKey: string): Draft {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null");
    if (typeof saved?.text === "string" && Array.isArray(saved.rows)) {
      const rows: Row[] = saved.rows.filter((row: Row | null) => typeof row?.id === "string" && typeof row.text === "string");
      const snapshot = saved.plan;
      // Drafts written before the group API used one version for each level.
      const version = snapshot?.context_version ?? `${snapshot?.subgroup_version}:${snapshot?.group_version}`;
      const plan = rows.length || snapshot ? {
        common_context: typeof snapshot?.common_context === "string" ? snapshot.common_context : "",
        context_version: typeof version === "string" && contextVersionPattern.test(version) ? version : "",
      } : undefined;
      return { ...saved, rows, plan };
    }
  } catch { /* A fresh editor remains available if browser storage is unavailable. */ }
  return { text: "", rows: [] };
}

function frontText(row: Row, commonContext = "") {
  if (typeof row.front === "string") return row.front;
  const text = row.text.trim();
  const heading = commonContext.trim().replaceAll("\r\n", "\n");
  const lines = text.replaceAll("\r\n", "\n");
  const material = heading && lines.startsWith(`${heading}\n`) ? lines.slice(heading.length).trimStart() : lines;
  return material.split("\n", 1)[0];
}

export default function BatchCardEditor({ group, onClose, onSaved }: {
  group: StudyGroup; onClose: () => void; onSaved: (count: number) => void;
}) {
  const storageKey = `memoricks-batch-v1-${group.id}`;
  const [draft, setDraft] = useState<Draft>(() => restoreDraft(storageKey));
  const current = useRef(draft);
  const stop = useRef(false);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [stale, setStale] = useState(false);
  const [templateVersion, setTemplateVersion] = useState(group.template_version);
  const plan = draft.plan;
  const needsRefresh = !!plan && (!plan.context_version || stale || draft.rows.some(
    row => row.preview && row.preview.template_version !== templateVersion,
  ));
  const locked = busy || !!draft.saving;
  const ready = draft.rows.filter(row => row.preview).length;

  useEffect(() => () => { stop.current = true; }, []);

  function update(next: Draft) {
    current.current = next;
    setDraft(next);
    try { sessionStorage.setItem(storageKey, JSON.stringify(next)); }
    catch { setStorageError(true); }
  }
  function rowUpdate(id: string, changes: Partial<Row>) {
    update({ ...current.current, rows: current.current.rows.map(row => row.id === id ? { ...row, ...changes } : row) });
  }
  async function waitForQuota() {
    while ((current.current.retryAt || 0) > Date.now()) {
      if (stop.current) return false;
      setStatus(`Limite da IA atingido. Retomando em ${Math.ceil((current.current.retryAt! - Date.now()) / 1000)} s…`);
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    return !stop.current;
  }
  async function withQuota<T>(operation: () => Promise<T>, label: string): Promise<T | undefined> {
    for (let attempt = 0; attempt <= 5; attempt++) {
      if (!await waitForQuota()) return;
      setStatus(label);
      try { return await operation(); }
      catch (cause) {
        if (!(cause instanceof ApiError) || cause.status !== 429) throw cause;
        update({ ...current.current, retryAt: Date.now() + cause.retryAfter * 1000 });
        if (attempt === 5 || cause.retryAfter > 600) {
          throw new Error("O limite continua ativo. A fila foi pausada e as prévias foram preservadas. Retome mais tarde.");
        }
      }
    }
  }
  function begin() {
    if (running.current) return false;
    running.current = true; stop.current = false;
    setBusy(true); setError(null);
    return true;
  }
  function finish() {
    running.current = false; setBusy(false); setStatus("");
  }
  async function organize() {
    if (!current.current.text.trim() || !begin()) return;
    try {
      const plan = await withQuota(() => api.batchPlan(group.id, current.current.text), "Identificando perguntas e assuntos…");
      if (!plan) return;
      if (!Array.isArray(plan.entries) || !contextVersionPattern.test(plan.context_version)) {
        throw new Error("Não foi possível confirmar o contexto do grupo. Atualize a página e tente organizar novamente.");
      }
      const { entries, ...context } = plan;
      setStale(false);
      update({ ...current.current, plan: context, rows: entries.map(text => ({ id: crypto.randomUUID(), text })) });
    } catch (cause) { setError((cause as Error).message); }
    finally { finish(); }
  }
  async function refreshQueue() {
    const snapshot = current.current;
    if (!snapshot.plan || snapshot.saving || !begin()) return;
    try {
      const latest = await api.studyGroup(group.id);
      if (!contextVersionPattern.test(latest.context_version)) throw new Error("Não foi possível confirmar o contexto do grupo. Atualize a página e tente novamente.");
      update({ ...snapshot,
        plan: { ...snapshot.plan, context_version: latest.context_version },
        rows: snapshot.rows.map(row => ({ ...row, error: undefined,
          preview: row.preview?.template_version === latest.template_version ? row.preview : undefined,
        })),
      });
      setTemplateVersion(latest.template_version);
      setStale(false);
    } catch (cause) { setError((cause as Error).message); }
    finally { finish(); }
  }
  async function generate() {
    const snapshot = current.current;
    const context = snapshot.plan;
    if (!context?.context_version || needsRefresh || snapshot.saving || !begin()) return;
    try {
      for (const [index, row] of snapshot.rows.entries()) {
        if (stop.current) break;
        if (row.preview) continue;
        rowUpdate(row.id, { error: undefined });
        try {
          const preview = await withQuota(
            () => api.generateBatchCard(group.id, { ...context, text: row.text, front_text: frontText(row, context.common_context) }),
            `Gerando card ${index + 1} de ${snapshot.rows.length}…`,
          );
          if (preview) rowUpdate(row.id, { preview });
        } catch (cause) {
          if (cause instanceof ApiError && cause.status === 409) setStale(true);
          rowUpdate(row.id, { error: (cause as Error).message });
          // Rate limit exhaustion, network uncertainty and context changes pause the queue.
          if (!(cause instanceof ApiError) || ![422, 502].includes(cause.status)) throw cause;
        }
      }
    } catch (cause) { setError((cause as Error).message); }
    finally { finish(); }
  }
  function editPreview(row: Row, values: Preview["values"]) {
    const preview = row.preview!;
    const mainFront = preview.template.fields.find(field => field.side === "front" && field.required)!;
    const front = values[mainFront.id];
    if (front !== preview.values[mainFront.id]) {
      rowUpdate(row.id, { front, preview: { ...preview, text: front, values } });
    } else {
      rowUpdate(row.id, { preview: { ...preview, values } });
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    for (const [index, row] of current.current.rows.entries()) {
      if (!row.preview) continue;
      const missing = row.preview.template.fields.find(field => field.required && !row.preview!.values[field.id]?.trim());
      if (missing) { setError(`Card ${index + 1}: preencha o campo ${missing.label} antes de salvar.`); return; }
    }
    if (!ready || !begin()) return;
    const pending = current.current.saving || {
      id: crypto.randomUUID(),
      cards: current.current.rows.filter(row => row.preview).map(row => ({
        text: row.preview!.text, values: row.preview!.values,
        template_version: row.preview!.template_version, source: row.preview!.source,
      })),
    };
    update({ ...current.current, saving: pending });
    try {
      const result = await api.saveBatch(group.id, pending.id, pending.cards);
      try { sessionStorage.removeItem(storageKey); } catch { /* Save has succeeded. */ }
      onSaved(result.count);
    } catch (cause) {
      // A network failure may happen after commit: retry the identical confirmation.
      if (cause instanceof ApiError && cause.status < 500) update({ ...current.current, saving: undefined });
      if (cause instanceof ApiError && cause.code === "template_changed") {
        setStale(true);
        setError("O modelo mudou antes do salvamento. Atualize a fila para gerar as prévias com o modelo atual.");
      } else {
        setError((cause as Error).message);
      }
    } finally { finish(); }
  }

  return <Modal titleId="batch-title" busy={busy} onClose={onClose}>
    <div className="spread">
      <div><p className="eyebrow">{group.title}</p><h2 id="batch-title">Criar vários cards com IA</h2></div>
      <button className="icon-button" aria-label="Fechar" disabled={busy} onClick={onClose}>×</button>
    </div>
    <p>A IA organiza seu material e completa os campos do modelo com respostas, exemplos e dicas. Revise antes de salvar.</p>
    <p className="muted">Até 50 cards por fila. O rascunho fica nesta aba ao fechar ou recarregar; mantenha a página aberta durante a geração.</p>
    {storageError && <p className="notice">O navegador não conseguiu guardar o rascunho. Mantenha esta janela aberta para preservar as prévias.</p>}
    {!plan ? <div className="form-stack">
      <label>Material de estudo<textarea rows={10} maxLength={40000} disabled={busy} value={draft.text}
        onChange={event => update({ ...draft, text: event.target.value })}
        placeholder={"Capítulo 1 — Aprendizado de máquina\nPergunta: O que é aprendizado supervisionado?\nResposta: ...\nPergunta: O que é um conjunto de teste?\nResposta: ..."} /></label>
      <small>{draft.text.length}/40.000 caracteres. Coloque cada pergunta em uma nova linha, seguida de sua resposta, se houver.</small>
      <button className="button primary" disabled={busy || !draft.text.trim()} onClick={organize}>Organizar perguntas</button>
    </div> : <form onSubmit={save} noValidate className="form-stack batch-list">
      <div className="generation-panel batch-panel">
        <strong>{ready} de {draft.rows.length} cards gerados</strong>
        <p>Confira o texto da frente de cada card abaixo. Use o material de apoio para fornecer respostas ou contexto à IA.</p>
        {plan.common_context && <p><strong>Contexto comum:</strong> {plan.common_context}</p>}
        <progress max={Math.max(1, draft.rows.length)} value={ready} aria-label="Cards gerados" />
        <div className="actions">
          {needsRefresh ? <button type="button" className="button primary" disabled={locked} onClick={refreshQueue}>Atualizar fila</button>
            : <button type="button" className="button primary" disabled={locked || ready === draft.rows.length || draft.rows.some(row => !row.text.trim() || !frontText(row, plan.common_context).trim())} onClick={generate}>
              {ready ? "Gerar cards restantes" : "Gerar cards"}
            </button>}
          <button type="button" className="button secondary" disabled={locked} onClick={() => {
            if (!draft.rows.length || window.confirm("Descartar esta fila e suas prévias para organizar outro material?"))
              update({ text: draft.text, rows: [], retryAt: draft.retryAt });
          }}>Recomeçar</button>
        </div>
      </div>
      {needsRefresh && <p className="notice">Atualize a fila para continuar. Suas entradas serão mantidas. As prévias de um modelo anterior precisam ser geradas novamente.</p>}
      {draft.rows.map((row, index) => <details className="context-panel" key={row.id}>
        <summary>Card {index + 1} · {row.preview ? "Pronto para revisar" : row.error ? "Falhou — tente novamente" : "Aguardando geração"} · {frontText(row, plan.common_context).slice(0, 75)}</summary>
        <fieldset disabled={locked} className="form-stack">
          {!row.preview && <label>Texto da frente do card {index + 1}<textarea rows={2} maxLength={5000} required value={frontText(row, plan.common_context)} onChange={event => rowUpdate(row.id, { front: event.target.value, error: undefined })} /></label>}
          <label>Material de apoio do card {index + 1}<textarea rows={3} maxLength={5000} required value={row.text} onChange={event => rowUpdate(row.id, { text: event.target.value, preview: undefined, error: undefined })} /></label>
          {row.error && <p role="alert" className="notice">{row.error}</p>}
          {row.preview && <>
            {row.preview.source === "demo" && <p className="notice">Demonstração: preencha os campos antes de estudar.</p>}
            <CardFields template={row.preview.template} values={row.preview.values} onChange={values => editPreview(row, values)} />
            <div className="preview-face"><CardContent template={row.preview.template} values={row.preview.values} /></div>
          </>}
          <button type="button" className="button secondary" onClick={() => update({ ...draft, rows: draft.rows.filter(item => item.id !== row.id) })}>Remover card {index + 1}</button>
        </fieldset>
      </details>)}
      {ready > 0 && ready < draft.rows.length && <p className="notice">Salvar confirma somente os {ready} cards gerados e encerra esta fila. Para incluir os demais, gere os restantes primeiro.</p>}
      {draft.saving && !busy && <p className="notice">A confirmação do salvamento não chegou. Tente novamente para verificar o mesmo lote sem duplicar cards.</p>}
      <div className="actions end sticky-actions"><button className="button primary" disabled={busy || !ready}>{draft.saving ? "Tentar salvar novamente" : `Salvar ${ready} cards`}</button></div>
    </form>}
    <div role="status" aria-live="polite">{status}</div>
    {busy && !draft.saving && <button type="button" className="button secondary" onClick={() => { stop.current = true; setStatus("Pausando após a requisição atual…"); }}>Pausar geração</button>}
    <ErrorMessage message={error} />
    {!busy && <button className="button secondary" onClick={onClose}>Fechar e manter rascunho</button>}
  </Modal>;
}
