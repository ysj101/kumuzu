const symbols = {
  input: (
    <>
      <path fill="#ff9bb7" d="M3 8h26v18H3z" />
      <path d="m3 8 13 10 13-10" fill="#ffd3dc" />
    </>
  ),
  observe: (
    <>
      <path d="m20 20 9 9" strokeWidth="5" />
      <circle cx="13" cy="13" r="10" fill="#73e4c4" />
      <path d="m8 13 4 4 6-7" />
    </>
  ),
  history: (
    <>
      <circle cx="16" cy="16" r="12" fill="#c7baff" />
      <path d="M16 9v8l6 3M2 5v8h8" />
    </>
  ),
};
export function RunIcon({ name }: { name: keyof typeof symbols }) {
  return (
    <svg
      aria-hidden="true"
      width="28"
      height="28"
      viewBox="0 0 32 32"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    >
      {symbols[name]}
    </svg>
  );
}
