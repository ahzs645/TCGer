// The workspace only needs printing identity and text. Keep the classic JSON
// index for clients that also display remote art. TCG1 is little endian:
// magic, metadata length, UTF-8 JSON, then one contiguous int8 matrix.
const MAGIC = 0x31474354;

function printing(row) {
  const id = row.externalId || row.exactPrintingId;
  return [
    id,
    row.setCode,
    row.setName,
    row.collectorNumber,
    row.rarity,
    row.releaseDate,
    row.exactPrintingId === id ? null : row.exactPrintingId,
  ];
}

function unpack([
  externalId,
  setCode,
  setName,
  collectorNumber,
  rarity,
  releaseDate,
  exact,
]) {
  return {
    externalId,
    setCode,
    setName,
    collectorNumber,
    rarity,
    releaseDate,
    exactPrintingId: exact ?? externalId,
  };
}

export function packGallery(artifact, vectors) {
  const { entries, vectors: _base64, ...header } = artifact;
  if (
    entries.length !== header.total ||
    vectors.byteLength !== header.total * header.dimension
  )
    throw new Error("Gallery rows and vectors disagree.");
  const rows = entries.map((row) => [
    row.name,
    row.recognitionFamilyId,
    row.printings?.length ? row.printings.map(printing) : [printing(row)],
  ]);
  const metadata = new TextEncoder().encode(
    JSON.stringify({ ...header, rows }),
  );
  const buffer = new ArrayBuffer(8 + metadata.length + vectors.byteLength);
  const view = new DataView(buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, metadata.length, true);
  new Uint8Array(buffer, 8).set(metadata);
  new Int8Array(buffer, 8 + metadata.length).set(vectors);
  return buffer;
}

export function unpackGallery(buffer) {
  const view = new DataView(buffer);
  if (buffer.byteLength < 8 || view.getUint32(0, true) !== MAGIC)
    throw new Error("Invalid scanner package.");
  const size = view.getUint32(4, true);
  if (8 + size >= buffer.byteLength)
    throw new Error("Truncated scanner package.");
  const { rows, ...header } = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, 8, size)),
  );
  const packed = new Int8Array(buffer, 8 + size);
  if (
    rows.length !== header.total ||
    packed.length !== header.total * header.dimension
  )
    throw new Error("Invalid scanner vector count.");
  const entries = rows.map(([name, recognitionFamilyId, values]) => {
    const printings = values.map(unpack);
    return { name, recognitionFamilyId, ...printings[0], printings };
  });
  return { raw: { ...header, entries, vectors: "" }, packed };
}
