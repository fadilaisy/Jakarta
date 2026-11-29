// Placeholder for the mini city: one isometric house whose window lights up when the claim confirms.
export default function MiniHouse({ lit }) {
  return (
    <svg width="90" height="80" viewBox="0 0 90 80" role="img" aria-label={lit ? "Your house: window lit (claimed)" : "Your house: window dark"}>
      <polygon points="45,4 86,26 45,48 4,26" fill="#c9c9c9" stroke="#777" />
      <polygon points="4,26 45,48 45,78 4,56" fill="#dcdcdc" stroke="#777" />
      <polygon points="45,48 86,26 86,56 45,78" fill="#bdbdbd" stroke="#777" />
      <polygon data-testid="window" points="58,48 72,40 72,52 58,60" fill={lit ? "var(--lit)" : "#555"} stroke="#555" />
    </svg>
  );
}
