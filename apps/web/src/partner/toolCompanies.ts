/** Компании в «Работе с инструментами»: ни одна карточка партнёра не пропадает. */

export type ToolOrgCard = { id: string; name: string; city: string };

export type ToolQuietRow = { orgId: string; name: string; city: string };

/**
 * Строки с событиями инструментов, компании без этих событий (но с комнатами)
 * и полный список городов по карточкам. «Без активности» за период сюда не дублируется.
 */
export function assembleToolCompanies<T extends { orgId: string | null; companyName: string; city: string }>(opts: {
  orgs: readonly ToolOrgCard[];
  partners: readonly T[];
  inactive: readonly { orgId: string }[];
}): { rows: T[]; quiet: ToolQuietRow[]; cities: string[] } {
  const byId = new Map(opts.orgs.map((org) => [org.id, org]));
  const inactiveIds = new Set(opts.inactive.map((row) => row.orgId));
  const partnerIds = new Set<string>();
  const rows = opts.partners.map((row) => {
    if (row.orgId) partnerIds.add(row.orgId);
    const card = row.orgId ? byId.get(row.orgId) : undefined;
    if (!card) return row;
    return { ...row, city: card.city || '', companyName: card.name || row.companyName };
  });
  const quiet = opts.orgs
    .filter((org) => org.id && !partnerIds.has(org.id) && !inactiveIds.has(org.id))
    .map((org) => ({ orgId: org.id, name: org.name, city: org.city || '' }));
  return {
    rows,
    quiet,
    cities: opts.orgs.map((org) => org.city || ''),
  };
}
