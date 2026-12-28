/** Ignore the common empty markers before considering another provider field. */
export function resolveVoipRecordingId(...candidates: unknown[]): string {
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' && typeof candidate !== 'number') continue;
    const value = String(candidate).trim();
    if (!value || /^(?:0+|false|null|undefined|none|-)$/i.test(value)) continue;
    return value;
  }
  return '';
}

/** Telefonchy CDR uses record_id=1 to indicate recording is enabled. */
export function resolveTelefonchyRecordingId(fileId: unknown, fileIdAlias: unknown, ...legacyIds: unknown[]): string {
  return resolveVoipRecordingId(fileId, fileIdAlias, ...legacyIds.filter(value => String(value).trim() !== '1'));
}
