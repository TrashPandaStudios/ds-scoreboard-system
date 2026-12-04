export interface ParsedTeamRoster {
  teamName: string;
  players: string[];
  duplicateCount: number;
}

export interface RosterParseResult {
  teams: ParsedTeamRoster[];
  detectedFormat: 'long' | 'wide' | null;
  warnings: string[];
  errors: string[];
  totalPlayers: number;
  totalDuplicates: number;
}

export interface SingleTeamParseResult {
  players: string[];
  duplicateCount: number;
  errors: string[];
}

export const MAX_TEAM_NAME_LENGTH = 255;
export const MAX_PLAYER_NAME_LENGTH = 120;

export const LONG_FORMAT_SAMPLE = `Team,Player
Red Phoenix,Alex Rivera
Red Phoenix,Maya Lin
Red Phoenix,Jordan Cruz
Red Phoenix,Samir Patel
Blue Comets,Devon Brooks
Blue Comets,Taylor Kim
Blue Comets,Riley Morgan`;

export const WIDE_FORMAT_SAMPLE = `Team,Player 1,Player 2,Player 3,Player 4,Player 5
Red Phoenix,Alex Rivera,Maya Lin,Jordan Cruz,Samir Patel,Casey Wu
Blue Comets,Devon Brooks,Taylor Kim,Riley Morgan,Morgan Lee,`;

function normalizeKey(value: string): string {
  return value.trim().toLowerCase();
}

function stripBom(text: string): string {
  return text.startsWith('\uFEFF') ? text.slice(1) : text;
}

function detectDelimiter(firstLine: string): string {
  if (firstLine.includes('\t')) return '\t';
  if (firstLine.includes(';') && !firstLine.includes(',')) return ';';
  return ',';
}

function parseDelimitedText(rawText: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i];

    if (inQuotes) {
      if (ch === '"') {
        if (rawText[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"' && cell.trim() === '') {
      inQuotes = true;
      cell = '';
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && rawText[i + 1] === '\n') {
        i++;
      }
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  return rows;
}

interface HeaderMapping {
  hasHeader: boolean;
  teamIdx: number;
  playerIndices: number[];
  firstNameIdx: number;
  lastNameIdx: number;
  formatHint: 'long' | 'wide' | null;
}

function inspectHeader(headerRow: string[]): HeaderMapping {
  const normalized = headerRow.map((h) => h.toLowerCase().trim());

  let teamIdx = -1;
  let firstNameIdx = -1;
  let lastNameIdx = -1;
  const playerIndices: number[] = [];

  normalized.forEach((h, idx) => {
    if (!h) return;
    if (
      teamIdx === -1 &&
      (h === 'team' ||
        h === 'team name' ||
        h === 'team_name' ||
        h === 'squad' ||
        h === 'club' ||
        h === 'school' ||
        h === 'organization' ||
        h.includes('team'))
    ) {
      teamIdx = idx;
      return;
    }

    if (
      firstNameIdx === -1 &&
      (h === 'first' || h === 'first name' || h === 'first_name' || h === 'firstname' || h === 'given name')
    ) {
      firstNameIdx = idx;
      return;
    }

    if (
      lastNameIdx === -1 &&
      (h === 'last' || h === 'last name' || h === 'last_name' || h === 'lastname' || h === 'surname' || h === 'family name')
    ) {
      lastNameIdx = idx;
      return;
    }

    if (
      h.includes('player') ||
      h.includes('pilot') ||
      h.includes('member') ||
      h.includes('striker') ||
      h.includes('roster') ||
      h.includes('competitor') ||
      h === 'name' ||
      h === 'full name' ||
      h === 'full_name' ||
      h === 'fullname'
    ) {
      playerIndices.push(idx);
    }
  });

  const hasHeader =
    teamIdx !== -1 ||
    playerIndices.length > 0 ||
    (firstNameIdx !== -1 && lastNameIdx !== -1);

  if (!hasHeader) {
    return {
      hasHeader: false,
      teamIdx: 0,
      playerIndices: [],
      firstNameIdx: -1,
      lastNameIdx: -1,
      formatHint: null,
    };
  }

  const resolvedTeamIdx = teamIdx !== -1 ? teamIdx : 0;
  let formatHint: 'long' | 'wide' | null = null;
  if (playerIndices.length > 1) {
    formatHint = 'wide';
  } else if (playerIndices.length === 1 || (firstNameIdx !== -1 && lastNameIdx !== -1)) {
    formatHint = 'long';
  }

  return {
    hasHeader: true,
    teamIdx: resolvedTeamIdx,
    playerIndices,
    firstNameIdx,
    lastNameIdx,
    formatHint,
  };
}

function splitCellPlayers(cell: string, delimiter: string): string[] {
  if (!cell.trim()) return [];
  const splitRegex = delimiter === ';' ? /\|/ : /[;|]/;
  return cell
    .split(splitRegex)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function parseTeamRosterImport(rawText: string): RosterParseResult {
  const cleaned = stripBom(rawText);
  if (!cleaned.trim()) {
    return {
      teams: [],
      detectedFormat: null,
      warnings: [],
      errors: [],
      totalPlayers: 0,
      totalDuplicates: 0,
    };
  }

  const nonEmptyFirstLine = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith('#'));

  if (!nonEmptyFirstLine) {
    return {
      teams: [],
      detectedFormat: null,
      warnings: [],
      errors: [],
      totalPlayers: 0,
      totalDuplicates: 0,
    };
  }

  const delimiter = detectDelimiter(nonEmptyFirstLine);
  const allRows = parseDelimitedText(cleaned, delimiter);

  const nonBlankRows: Array<{ rowNum: number; cells: string[] }> = [];
  allRows.forEach((cells, index) => {
    const hasContent = cells.some((c) => c.length > 0);
    if (!hasContent) return;
    if (cells[0].startsWith('#')) return;
    nonBlankRows.push({ rowNum: index + 1, cells });
  });

  if (nonBlankRows.length === 0) {
    return {
      teams: [],
      detectedFormat: null,
      warnings: [],
      errors: [],
      totalPlayers: 0,
      totalDuplicates: 0,
    };
  }

  const mapping = inspectHeader(nonBlankRows[0].cells);
  const dataRows = mapping.hasHeader ? nonBlankRows.slice(1) : nonBlankRows;

  const warnings: string[] = [];
  const errors: string[] = [];
  const buckets = new Map<string, { teamName: string; seen: Set<string>; players: string[]; duplicateCount: number }>();

  let maxPlayersInRow = 0;

  for (const { rowNum, cells } of dataRows) {
    const teamName = (cells[mapping.teamIdx] ?? '').trim();

    let rowPlayers: string[] = [];
    if (mapping.hasHeader && mapping.playerIndices.length > 0) {
      for (const idx of mapping.playerIndices) {
        if (idx < cells.length) {
          rowPlayers.push(...splitCellPlayers(cells[idx], delimiter));
        }
      }
    } else if (mapping.hasHeader && mapping.firstNameIdx !== -1 && mapping.lastNameIdx !== -1) {
      const first = (cells[mapping.firstNameIdx] ?? '').trim();
      const last = (cells[mapping.lastNameIdx] ?? '').trim();
      const combined = [first, last].filter(Boolean).join(' ').trim();
      if (combined) {
        rowPlayers.push(combined);
      }
    } else {
      for (let idx = 0; idx < cells.length; idx++) {
        if (idx === mapping.teamIdx) continue;
        rowPlayers.push(...splitCellPlayers(cells[idx], delimiter));
      }
    }

    if (!teamName) {
      if (rowPlayers.length > 0) {
        warnings.push(`Row ${rowNum}: Missing team name (skipped).`);
      }
      continue;
    }

    if (teamName.length > MAX_TEAM_NAME_LENGTH) {
      errors.push(`Row ${rowNum}: Team name "${teamName.slice(0, 32)}..." exceeds ${MAX_TEAM_NAME_LENGTH} characters.`);
      continue;
    }

    if (rowPlayers.length === 0) {
      warnings.push(`Row ${rowNum}: No player names listed for "${teamName}".`);
      continue;
    }

    if (rowPlayers.length > maxPlayersInRow) {
      maxPlayersInRow = rowPlayers.length;
    }

    const teamKey = normalizeKey(teamName);
    let bucket = buckets.get(teamKey);
    if (!bucket) {
      bucket = { teamName, seen: new Set(), players: [], duplicateCount: 0 };
      buckets.set(teamKey, bucket);
    }

    for (const playerName of rowPlayers) {
      if (playerName.length > MAX_PLAYER_NAME_LENGTH) {
        errors.push(
          `Row ${rowNum}: Player name "${playerName.slice(0, 32)}..." for "${bucket.teamName}" exceeds ${MAX_PLAYER_NAME_LENGTH} characters.`
        );
        continue;
      }
      const playerKey = normalizeKey(playerName);
      if (bucket.seen.has(playerKey)) {
        bucket.duplicateCount++;
      } else {
        bucket.seen.add(playerKey);
        bucket.players.push(playerName);
      }
    }
  }

  const teams: ParsedTeamRoster[] = [];
  let totalPlayers = 0;
  let totalDuplicates = 0;

  for (const bucket of buckets.values()) {
    if (bucket.players.length === 0) continue;
    teams.push({
      teamName: bucket.teamName,
      players: bucket.players,
      duplicateCount: bucket.duplicateCount,
    });
    totalPlayers += bucket.players.length;
    totalDuplicates += bucket.duplicateCount;
  }

  const detectedFormat: 'long' | 'wide' | null =
    teams.length === 0
      ? mapping.formatHint
      : mapping.formatHint ?? (maxPlayersInRow > 1 ? 'wide' : 'long');

  return {
    teams,
    detectedFormat,
    warnings,
    errors,
    totalPlayers,
    totalDuplicates,
  };
}

export function parseSingleTeamPlayerList(rawText: string): SingleTeamParseResult {
  const cleaned = stripBom(rawText);
  if (!cleaned.trim()) {
    return { players: [], duplicateCount: 0, errors: [] };
  }

  const seen = new Set<string>();
  const players: string[] = [];
  const errors: string[] = [];
  let duplicateCount = 0;

  const lines = cleaned.split(/\r?\n/);
  for (const line of lines) {
    const segments = line.split(/[\t;|]/);
    for (const rawSegment of segments) {
      const stripped = rawSegment
        .trim()
        .replace(/^(?:[-•*]\s+|\d+[.)]\s+)/, '')
        .replace(/^"|"$/g, '')
        .trim();

      if (!stripped) continue;

      if (stripped.length > MAX_PLAYER_NAME_LENGTH) {
        errors.push(`"${stripped.slice(0, 32)}..." exceeds ${MAX_PLAYER_NAME_LENGTH} characters.`);
        continue;
      }

      const key = normalizeKey(stripped);
      if (seen.has(key)) {
        duplicateCount++;
      } else {
        seen.add(key);
        players.push(stripped);
      }
    }
  }

  return { players, duplicateCount, errors };
}
