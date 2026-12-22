import { useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  CirclePlus,
  ExternalLink,
  Images,
  MapPin,
  Search,
  X,
  Camera,
  Maximize2,
} from "lucide-react"
import type { Catalog, Series } from "./catalog"
import { type Leads, type Note, type Sheet, asDraft, clues, emptyNote, pointOf } from "./model"

function download(value: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }))
  const link = document.createElement("a")
  link.href = url
  link.download = name + ".json"
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 3000)
}
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
const month = (s: Series) =>
  new Date(s.date + "T12:00Z").toLocaleDateString("fr-FR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
const labels = {
  open: "À revoir",
  later: "Plus tard",
  skip: "Écartée",
  ready: "Prête",
  linked: "Déjà sur le site",
}
function status(notes?: Note[]) {
  if (!notes?.length) return "À voir"
  if (notes.every((n) => n.state === "skip")) return labels.skip
  if (notes.some((n) => n.state === "open")) return "En cours"
  if (notes.some((n) => n.state === "later")) return labels.later
  if (notes.some((n) => n.state === "ready")) return labels.ready
  return labels.linked
}

function useNotebook(initial: Sheet) {
  const [notes, setNotes] = useState(initial.notes)
  const [sync, setSync] = useState("Enregistré sur ce Mac")
  const data = useRef({ revision: initial.revision, current: notes, saved: notes, busy: false })
  async function save() {
    const d = data.current
    if (d.busy || d.current === d.saved) return
    const snapshot = d.current
    d.busy = true
    try {
      const body = JSON.stringify({ revision: d.revision, notes: snapshot })
      const r = await fetch("/notes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: new Blob([body]).size < 60000,
      })
      if (!r.ok) {
        setSync(
          r.status === 409
            ? "Conflit entre onglets. Exporte tes notes avant de recharger."
            : "Échec de sauvegarde"
        )
        return
      }
      d.revision = (await r.json()).revision
      d.saved = snapshot
      if (d.current === snapshot) setSync("Enregistré sur ce Mac")
      else queueMicrotask(save)
    } catch {
      setSync("Échec de sauvegarde")
    } finally {
      d.busy = false
    }
  }
  useEffect(() => {
    function leave(event: BeforeUnloadEvent) {
      if (data.current.current !== data.current.saved) {
        event.preventDefault()
        event.returnValue = true
      }
    }
    function hide() {
      if (document.hidden) void save()
    }
    window.addEventListener("beforeunload", leave)
    document.addEventListener("visibilitychange", hide)
    return () => {
      window.removeEventListener("beforeunload", leave)
      document.removeEventListener("visibilitychange", hide)
    }
  }, [])
  function edit(slug: string, value: Note[]) {
    const d = data.current
    d.current = { ...d.current, [slug]: value }
    setNotes(d.current)
    setSync("Enregistrement…")
    void save()
  }
  return {
    notes,
    edit,
    sync,
    save,
    exportAll: () =>
      download({ revision: data.current.revision, notes: data.current.current }, "reperages-macojaune"),
  }
}

function Review({ library, initial }: { library: Catalog; initial: Sheet }) {
  const { series } = library
  const { notes, edit, sync, save, exportAll } = useNotebook(initial)
  const [query, search] = useState("")
  const [year, chooseYear] = useState("")
  const [filter, chooseFilter] = useState("")
  const [slug, choose] = useState(location.hash.slice(1) || localStorage.getItem("dernier") || "")
  const [slot, setSlot] = useState(0)
  const [gallery, showGallery] = useState(false)
  const [zoom, setZoom] = useState<number | null>(null)
  const [expanded, expand] = useState(false)
  const [menu, showMenu] = useState(false)
  const [leads, setLeads] = useState<Leads>({})
  useEffect(() => {
    let active = true
    async function refresh() {
      if (document.hidden) return
      try {
        const next = await load("/pistes")
        if (active) setLeads(next)
      } catch {
        // A missing or malformed hint file must not interrupt note taking.
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 15000)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [])
  const dialog = useRef<HTMLDialogElement>(null)
  const pane = useRef<HTMLElement>(null)
  const years = Array.from(new Set(series.map((s) => s.date.slice(0, 4))))
  const filtered = series.filter(
    (s) =>
      (!year || s.date.startsWith(year)) &&
      (!filter || status(notes[s.slug]) === filter) &&
      fold(
        [
          s.title,
          s.description,
          clues[s.slug],
          ...(notes[s.slug] ?? []).map((n) => n.title + " " + n.city + " " + n.memory),
        ].join(" ")
      ).includes(fold(query))
  )
  const current = series.find((s) => s.slug === slug) ?? series[0]!
  const { title, photos } = current
  const spots = notes[current.slug] ?? [emptyNote()]
  const n = spots[slot] ?? spots[0]!
  const index = series.indexOf(current)
  const lead = n.access === "private" ? undefined : leads[current.slug + ":" + (slot + 1)]
  const clue = n.access === "private" ? undefined : lead?.title || (slot === 0 && clues[current.slug])
  const point = pointOf(n.maps)
  const indexInFilter = filtered.indexOf(current)
  const quickPhotos = Array.from(
    new Set([
      current.cover,
      Math.floor(photos.length * 0.34),
      Math.floor(photos.length * 0.69),
      photos.length - 1,
      0,
      1,
      2,
    ])
  )
    .filter((i) => photos[i])
    .slice(0, 3)
  const done = series.filter(
    (s) => !["À voir", "En cours", "Plus tard"].includes(status(notes[s.slug]))
  ).length
  function go(s?: Series) {
    if (!s) return
    void save()
    choose(s.slug)
    setSlot(0)
    showMenu(false)
    showGallery(false)
    expand(false)
    setZoom(null)
    localStorage.setItem("dernier", s.slug)
    history.replaceState(null, "", "#" + s.slug)
    pane.current?.scrollTo(0, 0)
    window.scrollTo(0, 0)
  }
  function next(offset = 1) {
    const list = filtered.length ? filtered : series
    const i = list.indexOf(current)
    const target =
      i < 0 ? list.find((s) => series.indexOf(s) > index) : list[(i + offset + list.length) % list.length]
    go(target ?? list[0])
  }
  function update(patch: Partial<Note>) {
    const values = spots.slice()
    values[slot] = {
      ...n,
      ...patch,
      state:
        patch.state ?? (n.state === "ready" || n.state === "skip" || n.state === "linked" ? "open" : n.state),
    }
    edit(current.slug, values)
  }
  function skip(state: "skip" | "later") {
    update({ state })
    next()
  }
  function toggle(id: string) {
    update({ photos: n.photos.includes(id) ? n.photos.filter((v) => v !== id) : [...n.photos, id] })
  }
  function field(
    key: "title" | "city" | "country" | "address" | "maps" | "accessNotes" | "bestLight" | "bestPeriod",
    label: string,
    placeholder?: string
  ) {
    return (
      <label>
        {label}
        <input
          maxLength={6000}
          value={n[key]}
          placeholder={placeholder}
          onChange={(e) => update({ [key]: e.target.value })}
        />
      </label>
    )
  }
  const queryMap = [n.title || clue, n.address, n.city, n.country].filter(Boolean).join(", ")
  const mapUrl =
    "https://www.google.com/maps/search/?api=1&query=" +
    encodeURIComponent(point ? point.latitude + "," + point.longitude : queryMap)
  useEffect(() => {
    if (zoom !== null && !dialog.current?.open) dialog.current?.showModal()
    if (zoom === null) dialog.current?.close()
  }, [zoom])
  function movePhoto(offset: number) {
    setZoom(((zoom ?? 0) + offset + photos.length) % photos.length)
  }
  function picker(i: number) {
    const id = photos[i]!.id
    const chosen = n.photos.includes(id)
    return (
      <button
        className="pick"
        aria-pressed={chosen}
        aria-label={(chosen ? "Retirer" : "Retenir") + " la photo " + (i + 1)}
        disabled={!chosen && n.photos.length >= 20}
        onClick={() => toggle(id)}
      >
        {chosen ? <Check /> : <CirclePlus />}
      </button>
    )
  }
  return (
    <>
      <header>
        <strong>
          <Camera /> Shootareas
        </strong>
        <span>× Macojaune</span>
        <small role="status">{sync}</small>
        {sync.startsWith("Échec") && <button onClick={save}>Réessayer</button>}
        <button className="export" onClick={exportAll}>
          <ArrowDownToLine /> Notes
        </button>
      </header>
      <div className="layout">
        <aside className={menu ? "visible" : ""}>
          <button className="mobile close" onClick={() => showMenu(false)}>
            <X /> Fermer
          </button>
          <div className="filters">
            <h2>Les séries</h2>
            <div className="total">
              {series.length} séries ·{" "}
              {series.reduce((a, s) => a + s.photos.length, 0).toLocaleString("fr-FR")} photos
            </div>
            <div className="find">
              <Search />
              <input
                placeholder="Série, lieu, souvenir…"
                aria-label="Rechercher"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </div>
            <div className="pair">
              <select aria-label="Année" value={year} onChange={(e) => chooseYear(e.target.value)}>
                <option value="">Toutes les années</option>
                {years.map((y) => (
                  <option key={y}>{y}</option>
                ))}
              </select>
              <select aria-label="État" value={filter} onChange={(e) => chooseFilter(e.target.value)}>
                <option value="">Tous les états</option>
                {["À voir", "En cours", "Prête", "Plus tard", "Écartée", "Déjà sur le site"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </div>
            <div className="summary">
              <span>{filtered.length} séries</span>
              <span>
                {done} / {series.length} traitées
              </span>
            </div>
            <progress value={done} max={series.length} />
          </div>
          <nav aria-label="Séries par année">
            {filtered.length === 0 && (
              <p>
                Aucune série.{" "}
                <button
                  onClick={() => {
                    search("")
                    chooseYear("")
                    chooseFilter("")
                  }}
                >
                  Tout afficher
                </button>
              </p>
            )}
            {filtered.map((s, i) => (
              <div key={s.slug}>
                {s.date.slice(0, 4) !== filtered[i - 1]?.date.slice(0, 4) && <h3>{s.date.slice(0, 4)}</h3>}
                <button
                  className="row"
                  aria-current={current === s ? "true" : undefined}
                  onClick={() => go(s)}
                >
                  <img src={s.photos[s.cover]?.thumb} alt="" loading="lazy" />
                  <span>
                    <b>{s.title}</b>
                    <small>
                      {s.photos.length} photos · {status(notes[s.slug])}
                    </small>
                  </span>
                </button>
              </div>
            ))}
          </nav>
        </aside>
        <section ref={pane} className="work">
          <div className="wrap">
            <div className="meta">
              <button className="mobile" onClick={() => showMenu(true)}>
                <Images /> Séries
              </button>
              <span>
                {month(current)} · {photos.length} photos
              </span>
              <a href={"https://macojaune.com/series/" + current.slug} target="_blank" rel="noreferrer">
                Macojaune <ExternalLink />
              </a>
              <div className="paging">
                <button aria-label="Série précédente" onClick={() => next(-1)}>
                  <ArrowLeft />
                </button>
                <span>
                  {indexInFilter >= 0 ? indexInFilter + 1 : index + 1} /{" "}
                  {indexInFilter >= 0 ? filtered.length : series.length}
                </span>
                <button aria-label="Série suivante" onClick={() => next()}>
                  <ArrowRight />
                </button>
              </div>
            </div>
            <h1>{title}</h1>
            <p className="caption">{current.description}</p>
            <div className={gallery ? "gallery all" : "gallery"}>
              {(gallery ? photos.map((_, i) => i) : quickPhotos).map((i) => (
                <div key={photos[i]!.id} className="tile">
                  <button
                    className="photo"
                    aria-label={"Agrandir la photo " + (i + 1)}
                    onClick={() => setZoom(i)}
                  >
                    <img
                      alt={title + " · " + (i + 1)}
                      loading={gallery ? "lazy" : "eager"}
                      src={gallery ? photos[i]!.thumb : photos[i]!.display}
                    />
                    <Maximize2 />
                  </button>
                  {picker(i)}
                </div>
              ))}
            </div>
            <div className="strip">
              <button onClick={() => showGallery(!gallery)}>
                <Images />
                {gallery ? "Réduire" : "Voir les " + photos.length + " photos"}
              </button>
              <span>
                {n.photos.length ? n.photos.length + " / 20 retenues" : "Choisis les photos du lieu avec ⊕"}
              </span>
            </div>
            <div className="line">
              {spots.map((_, i) => (
                <button key={i} aria-pressed={slot === i} onClick={() => setSlot(i)}>
                  Lieu {i + 1}
                </button>
              ))}
              {spots.length < 100 && (
                <button
                  onClick={() => {
                    edit(current.slug, [...spots, emptyNote()])
                    setSlot(spots.length)
                    expand(false)
                  }}
                >
                  <CirclePlus /> Autre lieu
                </button>
              )}
              <small>{n.state === "open" ? "Notes privées" : labels[n.state]}</small>
            </div>
            <label className="question">
              C’était où ?
              <textarea
                maxLength={6000}
                rows={3}
                value={n.memory}
                placeholder="Décris le lieu en quelques mots. Un quartier, un repère, comment tu y es arrivé…"
                onChange={(e) => update({ memory: e.target.value })}
              />
            </label>
            {clue && (
              <div className="clue">
                <MapPin />
                <span>
                  Piste à confirmer · {clue}
                  {lead?.detail && <span className="lead-detail">{lead.detail}</span>}
                </span>
                {!n.title && (
                  <button
                    onClick={() => {
                      update({
                        title: clue,
                        city: n.city || lead?.city || "",
                        country: n.country || lead?.country || "",
                      })
                      expand(true)
                    }}
                  >
                    Reprendre
                  </button>
                )}
              </div>
            )}
            {current.slug === "kingmaax-grosse-montagne" && (
              <p>
                Vérifie si c’est déjà{" "}
                <a
                  href="https://dev-shootareas.marvinl.com/lieux/usine-grosse-montagne"
                  target="_blank"
                  rel="noreferrer"
                >
                  l’Usine Grosse Montagne
                </a>
                .
              </p>
            )}
            <div className="line actions">
              <button className="border" aria-expanded={expanded} onClick={() => expand(!expanded)}>
                <MapPin /> Localiser et préparer <ChevronDown />
              </button>
              {n.access !== "private" && (
                <a
                  href={queryMap || point ? mapUrl : "https://www.google.com/maps"}
                  target="_blank"
                  rel="noreferrer"
                >
                  Google Maps <ExternalLink />
                </a>
              )}
            </div>
            {expanded && (
              <section className="details">
                <h2>Préparer le spot</h2>
                <p>
                  Ton souvenir reste privé. Seuls ces champs et les photos choisies alimentent le brouillon.
                </p>
                {field("title", "Nom du lieu")}
                <div className="pair">
                  {field("city", "Commune")}
                  {field("country", "Territoire", "Guadeloupe, Martinique…")}
                </div>
                {field("address", "Repère ou adresse à partager")}
                {field("maps", "Coordonnées ou lien Google Maps", "Latitude, longitude")}
                {n.maps && (
                  <p role="status">
                    {point
                      ? "Point à vérifier · " + point.latitude + ", " + point.longitude
                      : "Point non identifié. Colle les coordonnées du repère, pas le centre de la carte."}
                  </p>
                )}
                <label>
                  Accès
                  <select
                    value={n.access}
                    onChange={(e) => update({ access: e.target.value as Note["access"] })}
                  >
                    <option value="unknown">À vérifier</option>
                    <option value="public">Accès public confirmé</option>
                    <option value="private">Privé, conserver hors ligne</option>
                  </select>
                </label>
                {field("accessNotes", "Comment y accéder ?")}
                <div className="pair">
                  {field("bestLight", "Lumière")}
                  {field("bestPeriod", "Meilleur moment")}
                </div>
                <label>
                  Description pour Shootareas
                  <textarea
                    rows={3}
                    maxLength={6000}
                    value={n.description}
                    onChange={(e) => update({ description: e.target.value })}
                  />
                </label>
                {n.photos.length > 0 && (
                  <div className="selected">
                    {n.photos.map((id) => {
                      const i = photos.findIndex((p) => p.id === id)
                      return (
                        <button
                          key={id}
                          onClick={() => toggle(id)}
                          aria-label={"Retirer la sélection " + (i + 1)}
                        >
                          {i >= 0 ? <img alt="" src={photos[i]?.thumb} /> : "Photo indisponible"}
                          <X />
                        </button>
                      )
                    })}
                  </div>
                )}
                {n.access === "private" ? (
                  <p>Lieu privé. Le transfert est désactivé.</p>
                ) : (
                  <>
                    <p>
                      Vérifie le lieu et les droits des images. Tu pourras compléter la fiche avant
                      publication.
                    </p>
                    <button
                      className="primary"
                      disabled={
                        !n.title.trim() ||
                        !n.country.trim() ||
                        !!(n.maps.trim() && !point) ||
                        n.photos.some((id) => !photos.some((p) => p.id === id))
                      }
                      onClick={() => update({ state: "ready" })}
                    >
                      <Check />
                      Valider ce brouillon
                    </button>
                    {(!n.title.trim() || !n.country.trim()) && (
                      <p>Renseigne au moins le nom du lieu et le territoire.</p>
                    )}
                    {n.state === "ready" && (
                      <div className="line transfer">
                        <button
                          className="border"
                          onClick={() => download(asDraft(current, n), current.slug + "-" + (slot + 1))}
                        >
                          <ArrowDownToLine />
                          1. Télécharger la fiche
                        </button>
                        <a
                          target="_blank"
                          rel="noreferrer"
                          href="https://dev-shootareas.marvinl.com/nouveau-lieu?import=serie"
                        >
                          2. Importer sur Shootareas DEV <ExternalLink />
                        </a>
                      </div>
                    )}
                  </>
                )}
                <button onClick={() => update({ state: "linked" })}>Ce lieu est déjà sur Shootareas</button>
              </section>
            )}
            <div className="line bottom">
              <button onClick={() => skip("skip")}>Écarter</button>
              <button onClick={() => skip("later")}>Plus tard</button>
              <button className="primary" onClick={() => next()}>
                Série suivante <ArrowRight />
              </button>
            </div>
          </div>
        </section>
      </div>
      <dialog
        ref={dialog}
        onClose={() => setZoom(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") movePhoto(-1)
          if (e.key === "ArrowRight") movePhoto(1)
        }}
      >
        {zoom !== null && photos[zoom] && (
          <>
            <img src={photos[zoom].full} alt={title} />
            <div className="line">
              <button onClick={() => movePhoto(-1)} aria-label="Photo précédente">
                <ArrowLeft />
              </button>
              <span>
                {zoom + 1} / {photos.length}
              </span>
              <button onClick={() => movePhoto(1)} aria-label="Photo suivante">
                <ArrowRight />
              </button>
              {picker(zoom)}
              <button onClick={() => setZoom(null)} aria-label="Fermer">
                <X />
              </button>
            </div>
          </>
        )}
      </dialog>
    </>
  )
}

const root = createRoot(document.getElementById("root")!)
async function load(url: string) {
  const res = await fetch(url)
  if (!res.ok) throw Error()
  return res.json()
}
Promise.all([load("/catalog"), load("/notes")])
  .then(([library, initial]) => {
    root.render(<Review library={library} initial={initial} />)
  })
  .catch(() =>
    root.render(<p>Impossible d’ouvrir les séries. Vérifie le serveur local puis recharge cette page.</p>)
  )
