"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { api } from "@/lib/api";
import { useResource } from "@/lib/useResource";
import CardBrowser from "./CardBrowser";
import CardEditor from "./CardEditor";
import CardLayoutForm from "./CardLayoutForm";
import BatchCardEditor from "./BatchCardEditor";
import StudyGroupForm from "./StudyGroupForm";
import { Loading } from "./StudyUI";
import "./content-management.css";

export default function GroupCardsScreen({ id, view }: { id: number; view: string }) {
  const loader = useCallback(() => api.studyGroup(id), [id]);
  const { data: group, error, reload, setData } = useResource(loader);
  const [creating, setCreating] = useState(false);
  const [batchCreating, setBatchCreating] = useState(false);
  const [settings, setSettings] = useState(view === "settings");
  const [editingLayout, setEditingLayout] = useState(false);
  const [notice, setNotice] = useState("");
  const [cardRevision, setCardRevision] = useState(0);
  const router = useRouter();
  async function refresh() {
    try { setData(await api.studyGroup(id)); }
    catch { setNotice("Alteração salva. Recarregue a página para atualizar os totais."); }
  }
  if (!group) return <main id="main-content" className="page content-page"><Link className="library-back-link" href="/themes">← Meus grupos</Link><Loading error={error} retry={reload} /></main>;
  const learned = view === "learned";
  return <main id="main-content" className="page group-cards-page content-page">
    <div className="group-navigation"><Link className="text-button" href="/themes">← Meus grupos</Link><button className="button secondary" onClick={() => setSettings(true)}>Configurar grupo</button></div>
    <div className="hero compact"><div><h1>{group.title}</h1><p className="lead">{group.stats.pending ? `${group.stats.pending} para revisar · ` : ""}{group.stats.total} {group.stats.total === 1 ? "card" : "cards"} · {group.stats.learned} {group.stats.learned === 1 ? "aprendido" : "aprendidos"}</p></div></div>
    <div className="group-main-actions">
      {!!group.stats.reviewable && <Link className="button primary" href={`/review/${id}?from=study-group${group.stats.pending ? "" : "&all=1"}`}>{group.stats.pending ? `Revisar ${group.stats.pending} ${group.stats.pending === 1 ? "card" : "cards"}` : "Praticar cards"}</Link>}
      <button className={`button ${group.stats.reviewable ? "secondary" : "primary"}`} onClick={() => setCreating(true)}>{group.stats.total ? "+ Criar card" : "+ Criar primeiro card"}</button>
      <button className="button secondary" onClick={() => setEditingLayout(true)}>Layout dos cards</button>
    </div>
    {notice && <p className="notice" role="status">{notice}</p>}
    {group.stats.attention > 0 && <p className="notice">{group.stats.attention} cards precisam de conteúdo completo. Abra os cards marcados para corrigir os campos.</p>}
    <nav className="tabs" aria-label="Cards do grupo"><Link href={`/study-groups/${id}`} aria-current={!learned ? "page" : undefined}>Em estudo <span>{group.stats.active}</span></Link><Link href={`/study-groups/${id}?view=learned`} aria-current={learned ? "page" : undefined}>Aprendidos <span>{group.stats.learned}</span></Link></nav>
    <CardBrowser key={`${learned}-${cardRevision}`} group={group} learned={learned} onChanged={refresh} />
    {settings && <StudyGroupForm group={group} onClose={() => setSettings(false)} onSaved={updated => { setData(updated); setCardRevision(value => value + 1); setSettings(false); setNotice("Configurações salvas."); }} onDeleted={() => router.push("/themes")} />}
    {editingLayout && <CardLayoutForm group={group} onClose={() => setEditingLayout(false)} onSaved={updated => { setData(updated); setCardRevision(value => value + 1); setEditingLayout(false); setNotice("Layout salvo."); }} />}
    {batchCreating && <BatchCardEditor group={group} onClose={() => setBatchCreating(false)} onSaved={count => { setBatchCreating(false); setNotice(`${count} cards criados.`); setCardRevision(value => value + 1); void refresh(); }} />}
    {creating && <CardEditor group={group} onBatch={() => { setCreating(false); setBatchCreating(true); }} onClose={() => setCreating(false)} onSaved={keepOpen => { if (!keepOpen) setCreating(false); setNotice(keepOpen ? "Cards atualizados." : "Card criado. Pronto para estudar."); setCardRevision(value => value + 1); void refresh(); }} />}
  </main>;
}
