/** The Scenoraa logo mark (magenta crescent + needle), as a crisp vector at any size. */
export function ScenoraaMark({ size = 28, color = '#DF0B89' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={(size * 131.33) / 159.09} viewBox="168.45 4.64 159.09 131.33" role="img" aria-label="Scenoraa">
      <mask id="scenoraa-cut">
        <rect x="168.45" y="4.64" width="159.09" height="131.33" fill="#fff" />
        <ellipse cx="265.39" cy="65.49" rx="64.21" ry="52.67" fill="#000" />
      </mask>
      <ellipse cx="247.99" cy="70.31" rx="79.55" ry="65.66" fill={color} mask="url(#scenoraa-cut)" />
      <polygon points="313.5,32.5 232.5,64.5 246.5,82.5" fill={color} />
    </svg>
  );
}
