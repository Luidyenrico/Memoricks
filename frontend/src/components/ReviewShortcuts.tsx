"use client";
import Link from "next/link";
import { CSSProperties, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import StudyGroupForm from "./StudyGroupForm";

function buttonTextColor(color: string) {
  const channels = color.match(/[a-f\d]{2}/gi);
  if (!channels || channels.length !== 3) return "#111827";
  const [r, g, b] = channels.map((channel) => {
    const value = parseInt(channel, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722 > 0.179 ? "#000000" : "#ffffff";
}

export default function ReviewShortcuts({ data }: { data: Awaited<ReturnType<typeof api.reviewShortcuts>> }) {
  const [creating, setCreating] = useState(false);
  const router = useRouter();
  return (
    <section className="review-shortcuts" aria-labelledby="shortcuts-title">
      <div className="section-heading">
        <div>
          <h2 id="shortcuts-title">Continue seus estudos</h2>
        </div>
        <Link className="text-button" href="/themes">Todos os grupos →</Link>
      </div>
      {data.length === 0 && (
        <p className="shortcut-empty">
          Seus grupos aparecerão aqui quando tiverem cards em estudo prontos
          para revisar.
        </p>
      )}
        <div className="shortcut-grid">
          {data.map((group) => (
            <article
              className="shortcut-card"
              key={group.id}
              style={
                {
                  "--topic-color": group.color,
                  "--topic-ink": buttonTextColor(group.color),
                } as CSSProperties
              }
            >
              <div className="shortcut-identity">
                <span className="topic-symbol" aria-hidden="true">
                  {group.title.slice(0, 2).toUpperCase()}
                </span>
                <div>

                  <h3>{group.title}</h3>
                </div>
              </div>
              <p className="muted">
                {group.stats.total} cards · {group.stats.learned}{" "}
                aprendidos
              </p>
              <div className="spread">
                <span className={group.stats.pending ? "tag accent" : "tag"}>
                  {group.stats.pending
                    ? `${group.stats.pending} para revisar`
                    : "Em dia · prática livre"}
                </span>
                <div className="actions wrap">
                <Link
                  className="button secondary"
                  aria-label={`Ver cards ${group.title}`}
                  href={`/study-groups/${group.id}`}
                >
                  Ver cards
                </Link>
                <Link
                  className="button primary"
                  aria-label={`${group.stats.pending ? "Revisar" : "Praticar"} ${group.title}`}
                  href={`/review/${group.id}?from=home${group.stats.pending ? "" : "&all=1"}`}
                >
                  {group.stats.pending ? "Revisar" : "Praticar"}
                </Link>
                </div>
              </div>
            </article>
          ))}
          <button
            type="button"
            className="shortcut-card shortcut-add-group"
            onClick={() => setCreating(true)}
          >
            <span className="shortcut-add-icon" aria-hidden="true">+</span>
            <strong>Adicionar grupo</strong>
          </button>
        </div>
      {creating && <StudyGroupForm
        onClose={() => setCreating(false)}
        onSaved={group => router.push(`/study-groups/${group.id}`)}
      />}
    </section>
  );
}
