/** How much each move counts while one goes over into another. A new change starts from what is seen now, so choosing quickly never makes a limb jump. */
export class Blend<T> {
  readonly shares = new Map<T, number>();
  private from = new Map<T, number>(); private to?: T; private at = 0; private long = 0;

  start(to: T | undefined, seconds: number) {
    this.from = new Map(this.shares); this.to = to; this.at = 0; this.long = seconds;
    if (to !== undefined && !this.shares.has(to)) this.shares.set(to, 0);
    this.step(0);
  }
  step(seconds: number) {
    this.at += seconds;
    const part = this.long > 0 ? Math.min(1, this.at / this.long) : 1;
    for (const move of [...this.shares.keys()]) {
      const was = this.from.get(move) ?? 0, share = was + ((move === this.to ? 1 : 0) - was) * part;
      if (part === 1 && move !== this.to) this.shares.delete(move); else this.shares.set(move, share);
    }
  }
  clear() { this.shares.clear(); this.from.clear(); this.to = undefined; }
}
