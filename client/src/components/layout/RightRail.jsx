export default function RightRail({ children, className = '' }) {
  if (!children) return null;
  return (
    <aside
      aria-label="Contextual sidebar"
      className={`hidden w-[316px] min-w-[316px] shrink-0 lg:block ${className}`}
    >
      <div
        className="sticky flex flex-col gap-4 pb-6"
        style={{
          top: '73px',
          maxHeight: 'calc(100vh - 73px)',
          overflowY: 'auto',
        }}
      >
        {children}
      </div>
    </aside>
  );
}
