/** Word diff for proposed changes. Small inputs only (a paragraph or a table row), so a plain LCS table is plenty. */

export type DiffOp = { type: "same" | "del" | "ins"; text: string };

export function wordDiff(before: string, after: string): DiffOp[] {
  const a = before.split(/\s+/).filter(Boolean), b = after.split(/\s+/).filter(Boolean);
  const n = a.length, m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const raw: DiffOp[] = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { raw.push({ type: "same", text: a[i] }); i++; j++; }
    else if (j < m && (i >= n || lcs[i][j + 1] >= lcs[i + 1][j])) { raw.push({ type: "ins", text: b[j] }); j++; }
    else { raw.push({ type: "del", text: a[i] }); i++; }
  }
  // A lone short word kept between two edits reads as noise ("- around + or - invite"), so fold it into both sides.
  const cleaned: DiffOp[] = [];
  raw.forEach((op, index) => {
    const prev = raw[index - 1], next = raw[index + 1];
    if (op.type === "same" && op.text.length <= 3 && prev && next && prev.type !== "same" && next.type !== "same") {
      cleaned.push({ type: "del", text: op.text }, { type: "ins", text: op.text });
    } else cleaned.push(op);
  });
  // Group each run of edits as all deletions, then all insertions, and join words of one kind.
  const grouped: DiffOp[] = [];
  let dels: string[] = [], ins: string[] = [];
  const flush = () => {
    if (dels.length) grouped.push({ type: "del", text: dels.join(" ") });
    if (ins.length) grouped.push({ type: "ins", text: ins.join(" ") });
    dels = []; ins = [];
  };
  for (const op of cleaned) {
    if (op.type === "del") dels.push(op.text);
    else if (op.type === "ins") ins.push(op.text);
    else {
      flush();
      const last = grouped[grouped.length - 1];
      if (last?.type === "same") last.text += ` ${op.text}`; else grouped.push({ ...op });
    }
  }
  flush();
  return grouped;
}

/** Counts words added and removed, for the change card's summary. */
export function diffStats(ops: DiffOp[]) {
  const count = (type: DiffOp["type"]) => ops.filter(op => op.type === type).reduce((sum, op) => sum + op.text.split(" ").length, 0);
  return { added: count("ins"), removed: count("del") };
}
