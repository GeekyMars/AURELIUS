import './desert.css';

/**
 * Non-interactive atmospheric artwork, loaded only when cinema is on.
 * Independent of route, scrolling, graphics quality, and reduced-motion state.
 */
export default function DesertBackdrop() {
  return (
    <div className="arb-desert-backdrop" aria-hidden="true">
      <div className="arb-desert-strata" />
      <div className="arb-desert-grain" />
    </div>
  );
}
