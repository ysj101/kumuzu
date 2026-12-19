type Props = { label: string; onRemove: () => void };

export const RemoveButton = ({ label, onRemove }: Props) => {
  const action = `${label}を構成図から削除`;
  return (
    <button
      type="button"
      className="quiet remove-node"
      aria-label={action}
      title={action}
      onClick={onRemove}
    >
      <TrashIcon />
    </button>
  );
};

export const TrashIcon = () => (
  <svg
    aria-hidden="true"
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7" />
  </svg>
);
