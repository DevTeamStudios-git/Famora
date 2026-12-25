/** Seven-segment digits, drawn, so no font has to be loaded. */
const BARS = {
  a: "2,1 9,1 10,2 9,3 2,3 1,2", b: "10,2 11,3 11,9 10,10 9,9 9,3", c: "10,11 11,12 11,18 10,19 9,18 9,12", d: "2,18 9,18 10,19 9,20 2,20 1,19",
  e: "1,11 2,12 2,18 1,19 0,18 0,12", f: "1,2 2,3 2,9 1,10 0,9 0,3", g: "2,9.5 9,9.5 10,10.5 9,11.5 2,11.5 1,10.5",
} as const;
const SHAPES: Record<string, string> = {
  0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc", 8: "abcdefg", 9: "abcdfg",
  A: "abcefg", B: "cdefg", C: "adef", D: "bcdeg", E: "adefg", F: "aefg", "−": "g",
};
export function SevenSegment({ text }: { text: string }) {
  return (
    <span className="c-seven" aria-hidden>
      {[...text].map((char, index) => {
        const shape = SHAPES[char];
        if (shape)
          return (
            <svg key={index} viewBox="-1 0 13 21">
              {Object.entries(BARS).map(([bar, points]) => <polygon key={bar} points={points} opacity={shape.includes(bar) ? 1 : 0.07} />)}
            </svg>
          );
        if (char === "." || char === ",")
          return <svg key={index} viewBox="0 0 5 21" className="dot"><circle cx="2" cy="19" r="1.6" />{char === "," && <path d="M2.6 19.5 1 22.4" stroke="currentColor" strokeWidth="1.4" />}</svg>;
        return <span key={index}>{char}</span>;
      })}
    </span>
  );
}
