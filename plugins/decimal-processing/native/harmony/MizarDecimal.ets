import engine from 'libmizar_decimal.so';

interface BatchInput { input: string }
let pending: number = 0;
export async function decimalBatch(json: string): Promise<string> {
  if (pending >= 2 || json.length > 131100) return '';
  const args = JSON.parse(json) as BatchInput;
  if (!args || typeof args.input !== 'string' || args.input.length > 131072) return '';
  pending++;
  try {
    return await engine.decimalBatch(args.input);
  } finally {
    pending--;
  }
}
