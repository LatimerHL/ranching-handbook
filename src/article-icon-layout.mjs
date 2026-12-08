export function iconStackLayout(count, capacity = count) {
  const rows = Math.max(count > 2 ? 2 : 1, Math.ceil(count / capacity));
  const columns = Math.ceil(count / rows);
  const positions = [];

  // Each icon spans two tracks so shorter rows can be centered without changing reading order.
  for (let row = 0; row < rows; row++) {
    const rowCount = Math.ceil((count - row) / rows);
    for (let column = 0; column < rowCount; column++) {
      positions.push({ row: row + 1, column: columns - rowCount + 2 * column + 1 });
    }
  }
  return { columns, positions };
}
