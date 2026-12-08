import { jsonResponse, type PagesContext } from '../../_shared';

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const origin = new URL(context.request.url).origin;
  const assets = context.env.ASSETS;
  if (!assets) {
    return jsonResponse({ ok: false, error: 'ASSETS_BINDING_UNAVAILABLE' }, 503);
  }
  const sbomRes = await assets.fetch(new Request(`${origin}/generated/sbom.cdx.json`));
  if (!sbomRes.ok) {
    return jsonResponse({ ok: false, error: 'SBOM_NOT_FOUND' }, 404);
  }
  const bom = (await sbomRes.json()) as Record<string, unknown>;
  const sigRes = await assets.fetch(new Request(`${origin}/generated/sbom.cdx.json.sig`));
  const sig = sigRes.ok ? ((await sigRes.json()) as Record<string, unknown>) : null;
  const comps = Array.isArray(bom.components) ? (bom.components as Array<Record<string, unknown>>) : [];
  const deps = Array.isArray(bom.dependencies) ? bom.dependencies : [];
  const serialNumber = String(bom.serialNumber || '');
  return jsonResponse({
    ok: Boolean(sig?.selfVerified ?? true),
    bomFormat: String(bom.bomFormat || 'CycloneDX'),
    specVersion: String(bom.specVersion || '1.5'),
    serialNumber,
    rfc4122_valid: /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(serialNumber),
    sbom_sha256: String(sig?.sbomSha256Hex || ''),
    ed25519_verified: Boolean(sig?.selfVerified),
    ed25519_public_key_hex: String(sig?.publicKeyHex || ''),
    ed25519_signature_hex: String(sig?.signatureHex || ''),
    signed_at_iso: String(sig?.signedAtIso || new Date().toISOString()),
    component_count: comps.length,
    dependency_node_count: deps.length,
    gpl_agpl_count: Number(sig?.forbiddenCopyleftCount ?? 0),
    download_cdx_url: '/generated/sbom.cdx.json',
    download_sig_url: '/generated/sbom.cdx.json.sig',
    components: comps.map((c) => {
      const props = Array.isArray(c.properties) ? (c.properties as Array<Record<string, string>>) : [];
      const eco = props.find((p) => p.name === 'caelus:ecosystem')?.value || 'generic';
      const lics = Array.isArray(c.licenses) ? (c.licenses as Array<Record<string, unknown>>) : [];
      const licObj = lics[0];
      const license = String(
        licObj?.expression ||
          (licObj?.license as Record<string, string> | undefined)?.id ||
          (licObj?.license as Record<string, string> | undefined)?.name ||
          'UNSPECIFIED'
      );
      const hashes = Array.isArray(c.hashes) ? (c.hashes as Array<Record<string, string>>) : [];
      return {
        name: String(c.name || ''),
        version: String(c.version || ''),
        ecosystem: eco,
        license,
        purl: String(c.purl || ''),
        hash_short: String(hashes[0]?.content || '').slice(0, 16),
      };
    }),
  });
}
