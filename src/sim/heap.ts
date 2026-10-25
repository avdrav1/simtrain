/** A binary min-heap of numbers by weight, for the cheapest routes: the Track tool's and the rival railroad's. */
export class MinHeap {
  private readonly weights: number[] = [];
  private readonly values: number[] = [];

  get size(): number {
    return this.values.length;
  }

  push(weight: number, value: number): void {
    let i = this.values.length;
    this.weights.push(weight);
    this.values.push(value);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.weights[parent]! <= weight) break;
      this.weights[i] = this.weights[parent]!;
      this.values[i] = this.values[parent]!;
      i = parent;
    }
    this.weights[i] = weight;
    this.values[i] = value;
  }

  /** The lightest [weight, value]; only on a heap that isn't empty. */
  pop(): [number, number] {
    const top: [number, number] = [this.weights[0]!, this.values[0]!];
    const weight = this.weights.pop()!;
    const value = this.values.pop()!;
    const n = this.values.length;
    if (n === 0) return top;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= n) break;
      if (child + 1 < n && this.weights[child + 1]! < this.weights[child]!) child++;
      if (this.weights[child]! >= weight) break;
      this.weights[i] = this.weights[child]!;
      this.values[i] = this.values[child]!;
      i = child;
    }
    this.weights[i] = weight;
    this.values[i] = value;
    return top;
  }
}
