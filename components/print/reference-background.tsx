export function ReferenceBackground({
  asset,
  alt,
}: {
  asset: string;
  alt: string;
}) {
  return (
    <img
      className="reference-background"
      src={`/print-templates/${asset}.webp`}
      alt={alt}
    />
  );
}
