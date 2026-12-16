// Adapted from AlchemiZhou/dhsheet 967ffff (GPL-3.0).
export const referenceCSS = `
.reference-sheet {
  position: relative;
  box-sizing: border-box;
  width: 210mm;
  height: 297mm;
  flex-shrink: 0;
  background: white;
  color: var(--reference-ink, #243d34);
  overflow: hidden;
}
.reference-sheet .reference-background {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  object-fit: fill;
}
.reference-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.reference-character-portrait {
  position: absolute;
  box-sizing: border-box;
  /* Original page-two rules are approximately .95pt. */
  border: .95pt solid var(--reference-primary, #3d3d3d);
  background: #fff;
  padding: 2pt;
  overflow: hidden;
}
.reference-character-portrait img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.reference-portrait-title {
  position: absolute;
  left: 3.7%;
  top: 7.6%;
  width: 32.2%;
  height: 1.3%;
  text-align: center;
  color: #292929;
  font: bold 8.5pt Arial, "Noto Sans CJK SC", sans-serif;
}
.sheet-print-mono .reference-character-portrait {
  border-color: #303030;
}
.reference-sheet .reference-field {
  position: absolute;
  box-sizing: border-box;
  padding: 0 2pt;
  margin: 0;
  border: 0;
  color: var(--reference-ink, #243d34);
  font-family: "Reference Ink", serif;
  font-weight: 400;
  line-height: 1.12;
  overflow: hidden;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  display: flex;
  flex-direction: column;
  justify-content: center;
}
.reference-sheet .reference-question {
  padding: 0;
  font-family: Arial, "Noto Sans CJK SC", sans-serif;
  font-weight: 600;
  color: #292929;
  justify-content: flex-start;
}
.reference-sheet .reference-equipment-value {
  transform: translateY(2pt);
}
.reference-sheet .reference-prose {
  justify-content: flex-start;
  line-height: 1.4;
}
.reference-story-mask {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.reference-story-title {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #292929;
  font:
    bold 8.5pt Arial,
    "Noto Sans CJK SC",
    sans-serif;
}
.reference-sheet .reference-armor-threshold {
  text-align: center;
  padding-inline: 4pt;
}
.reference-sheet .reference-marks {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  color: var(--reference-ink, #243d34);
}
.reference-sheet .reference-tick {
  stroke: currentColor;
  fill: none;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.reference-sheet .reference-meta {
  position: absolute;
  bottom: 2px;
  right: 8px;
  font-size: 6px;
  color: #616161;
}
.sheet-print-mono .reference-sheet .reference-field,
.sheet-print-mono .reference-sheet .reference-marks {
  color: #303030 !important;
}
.reference-companion .reference-companion-portrait {
  position: absolute;
  object-fit: contain;
  background: #fff;
  aspect-ratio: 1;
}
.reference-companion [data-reference-field="companion:evasion"],
.reference-companion [data-reference-field^="companion:experienceBonus"] {
  text-align: center !important;
}
.reference-companion .reference-companion-description-label {
  position: absolute;
  left: 28.2%;
  top: 14.3%;
  color: #3d4937;
  font-size: 12px;
  font-weight: 700;
}
`;
