"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CSSProperties, useState } from "react";
import { api } from "@/lib/api";
import { useResource } from "@/lib/useResource";
import { EmptyState, Loading } from "./StudyUI";
import StudyGroupForm from "./StudyGroupForm";
import "./content-management.css";

export default function GroupsScreen() {
  const { data: groups, error, reload } = useResource(api.studyGroups);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState("");
  const router = useRouter();
  const visible = groups?.filter(group => group.title.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  return <main id="main-content" className="page groups-page content-page">
    <div className="hero compact"><div><h1>Meus grupos</h1><p className="lead">Escolha um grupo e abra seus cards.</p></div>
      <button className="button primary" onClick={() => setCreating(true)}>+ Novo grupo</button></div>
    {!groups ? <Loading error={error} retry={reload} /> : !groups.length ?
      <EmptyState title="O que você quer aprender?"><p>Crie um grupo. Depois, adicione seus primeiros cards.</p><button className="button primary" onClick={() => setCreating(true)}>Criar meu primeiro grupo</button></EmptyState> : <>
      {groups.length > 5 && <label className="group-search">Buscar grupos<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Nome do grupo…" /></label>}
      {!visible?.length ? <EmptyState title="Nenhum grupo encontrado"><p>Experimente outro nome.</p></EmptyState> :
      <div className="direct-group-list">{visible.map(group => <article key={group.id} className="direct-group" style={{ "--topic-color": group.color } as CSSProperties}>
        <Link className="direct-group-content" href={`/study-groups/${group.id}`}><h2>{group.title}</h2><p>{group.stats.total} {group.stats.total === 1 ? "card" : "cards"} · {group.stats.learned} {group.stats.learned === 1 ? "aprendido" : "aprendidos"}</p></Link>
        <div className="direct-group-action">{group.stats.reviewable ? <Link className="button secondary" href={`/review/${group.id}?from=library${group.stats.pending ? "" : "&all=1"}`}>{group.stats.pending ? `Revisar ${group.stats.pending}` : "Praticar"}</Link> : <Link className="text-button" href={`/study-groups/${group.id}`}>{group.stats.total ? "Ver cards" : "Criar primeiro card"}</Link>}</div>
      </article>)}</div>}
    </>}
    {creating && <StudyGroupForm onClose={() => setCreating(false)} onSaved={group => { setCreating(false); router.push(`/study-groups/${group.id}`); }} />}
  </main>;
}
