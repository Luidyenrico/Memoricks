"use client";

import { FormEvent, useState } from "react";
import { api, CardField, StudyGroup } from "@/lib/api";
import Modal from "./Modal";
import TemplateEditor from "./TemplateEditor";
import { ErrorMessage } from "./StudyUI";

export default function CardLayoutForm({ group, onClose, onSaved }: {
  group: StudyGroup;
  onClose: () => void;
  onSaved: (group: StudyGroup) => void;
}) {
  const [template, setTemplate] = useState(group.template);
  const [side, setSide] = useState<CardField["side"]>("front");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const unnamed = template.fields.find(field => !field.label.trim());
    if (unnamed) {
      setError(`Dê um nome a todos os campos ${unnamed.side === "front" ? "da frente" : "do verso"}.`);
      return;
    }
    setBusy(true);
    try {
      onSaved(await api.updateCardLayout(group.id, template, group.version));
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal titleId="card-layout-title" onClose={onClose} busy={busy} className="card-layout-modal">
      <div className="card-layout-header">
        <div className="spread">
          <h2 id="card-layout-title">Layout dos cards</h2>
          <button type="button" className="icon-button" aria-label="Fechar" disabled={busy} onClick={onClose}>×</button>
        </div>
        <div className="segmented card-layout-sides" role="group" aria-label="Lado do card">
          <button type="button" aria-pressed={side === "front"} disabled={busy} onClick={() => setSide("front")}>Frente</button>
          <button type="button" aria-pressed={side === "back"} disabled={busy} onClick={() => setSide("back")}>Verso</button>
        </div>
      </div>
      <form onSubmit={save}>
        <fieldset disabled={busy} className="form-stack">
          <TemplateEditor value={template} onChange={setTemplate} side={side} onSideChange={setSide} />
          <p className="muted">A aparência dos campos também muda nos cards existentes. Para aplicar mudanças na estrutura a um card antigo, atualize o modelo no editor desse card.</p>
          <ErrorMessage message={error} />
          <div className="actions end sticky-actions">
            <button type="button" className="button secondary" onClick={onClose}>Cancelar</button>
            <button className="button primary">{busy ? "Salvando…" : "Salvar layout"}</button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
