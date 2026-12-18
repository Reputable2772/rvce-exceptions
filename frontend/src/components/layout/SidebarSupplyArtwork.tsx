/**
 * Theme-aware uploaded supply-chain illustration placed in the sidebar's
 * vertical whitespace between navigation and the bottom system-status card.
 */
export function SidebarSupplyArtwork() {
  const sharedStyle = {
    opacity: "var(--sidebar-art-opacity)",
    filter: "var(--sidebar-art-filter)",
    mixBlendMode: "var(--sidebar-art-blend)" as React.CSSProperties["mixBlendMode"],
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none select-none flex-1 min-h-[110px] w-full overflow-hidden flex items-center justify-center my-2"
    >
      <img
        src="/sidebar-supply-dark.png"
        alt=""
        loading="lazy"
        style={sharedStyle}
        className="sidebar-art-dark w-full max-w-[208px] h-auto max-h-full object-contain [mask-image:linear-gradient(to_bottom,transparent_0%,black_18%,black_88%,transparent_100%)]"
      />
      <img
        src="/sidebar-supply-light.png"
        alt=""
        loading="lazy"
        style={sharedStyle}
        className="sidebar-art-light w-full max-w-[208px] h-auto max-h-full object-contain [mask-image:linear-gradient(to_bottom,transparent_0%,black_18%,black_88%,transparent_100%)]"
      />
    </div>
  );
}
