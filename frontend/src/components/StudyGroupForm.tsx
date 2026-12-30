"use client";
import { FormEvent, useRef, useState } from "react";
import { api, StudyGroup } from "@/lib/api";
import Modal from "./Modal";
import { ErrorMessage } from "./StudyUI";

export default function StudyGroupForm({ group, onClose, onSaved, onDeleted }: {
  group?: StudyGroup; onClose: () => void; onSaved: (group: StudyGroup) => void; onDeleted?: () => void;
}) {
  const [title, setTitle] = useState(group?.title || "");
  const [context, setContext] = useState(group?.context || "");
  const [description, setDescription] = useState(group?.description || "");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const focus = useRef<HTMLInputElement>(null);
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(null);
    try {
      const saved = group ? await api.updateStudyGroup(group.id, {
        title, context, description, version: group.version, parent_version: group.parent_version,
      }) : await api.createStudyGroup({ title });
      onSaved(saved);
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!group) return;
    setBusy(true); setError(null);
    try { await api.deleteStudyGroup(group); onDeleted?.(); }
    catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  }
  return <Modal titleId="study-group-title" onClose={onClose} busy={busy} initialFocusRef={focus} className={group ? "group-settings-modal" : "group-create-modal"}>
    <div className="spread"><h2 id="study-group-title">{deleting ? `Excluir ${group?.title}?` : group ? "Configurar grupo" : "Novo grupo"}</h2>
      <button className="icon-button" type="button" aria-label="Fechar" disabled={busy} onClick={onClose}>×</button></div>
    {deleting ? <><p className="muted">Este grupo está vazio. Nenhum card será removido.</p><ErrorMessage message={error} />
      <div className="actions end"><button className="button secondary" disabled={busy} onClick={() => { setDeleting(false); setError(null); }}>Cancelar</button>
      <button className="button danger-button" disabled={busy} onClick={remove}>Excluir grupo</button></div></> :
    <form onSubmit={save}><fieldset disabled={busy} className="form-stack">
      {!group && <p className="muted">Dê um nome ao que você quer estudar. Os cards já vêm com pergunta e resposta; personalize depois, se quiser.</p>}
      <label>Nome do grupo<input ref={focus} required maxLength={100} value={title} onChange={event => setTitle(event.target.value)} placeholder="Ex.: Inglês, Python, História" /></label>
      {group && <>
        <label>Descrição <small>· opcional</small><textarea rows={2} maxLength={2000} value={description} onChange={event => setDescription(event.target.value)} /></label>
        <label>Como a IA deve explicar <small>· opcional</small><textarea rows={4} maxLength={24002} value={context} onChange={event => setContext(event.target.value)} placeholder="Ex.: Sou iniciante. Explique em português e use exemplos do dia a dia." /></label>
        <p className="muted">Essa orientação vale para os próximos cards criados com IA.</p>
      </>}
      <ErrorMessage message={error} />
      <div className="actions end sticky-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button><button className="button primary">{busy ? "Salvando…" : group ? "Salvar alterações" : "Criar grupo"}</button></div>
    </fieldset></form>}
    {!deleting && group?.stats.total === 0 && <button className="text-button danger" disabled={busy} onClick={() => { setDeleting(true); setError(null); }}>Excluir grupo vazio</button>}
  </Modal>;
}
