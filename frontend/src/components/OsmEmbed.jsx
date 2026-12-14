// Keyless fallback map (OpenStreetMap embed). Used when no Google Maps key is set,
// so trips and routes still show a real map instead of an empty box.
function OsmEmbed({ points = [], className = 'h-72', note }) {
  const valid = points
    .map((p) => ({ lat: Number(p.lat), lng: Number(p.lng) }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))

  if (valid.length === 0) return null

  const lats = valid.map((p) => p.lat)
  const lngs = valid.map((p) => p.lng)
  // Pad the box so a single point (or a tight cluster) is not zoomed in too far
  const pad = Math.max((Math.max(...lats) - Math.min(...lats)) * 0.2, 0.04)
  const padLng = Math.max((Math.max(...lngs) - Math.min(...lngs)) * 0.2, 0.04)
  const bbox = [
    Math.min(...lngs) - padLng,
    Math.min(...lats) - pad,
    Math.max(...lngs) + padLng,
    Math.max(...lats) + pad,
  ].join(',')
  const first = valid[0]
  const src =
    `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}` +
    `&layer=mapnik&marker=${first.lat},${first.lng}`

  return (
    <div>
      <iframe
        title="Trip map"
        src={src}
        loading="lazy"
        className={`${className} w-full rounded-2xl border border-slate-200`}
      />
      {note && <p className="mt-2 text-xs text-slate-500">{note}</p>}
    </div>
  )
}

export default OsmEmbed
