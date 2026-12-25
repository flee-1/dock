import { useEffect, useRef, type FC } from "react";
import { SpringRigController } from "./springRig";
import { UI_RIGS } from "./rigs";

/**
 * Custom-designed monochromatic SVG interface icon collection owned exclusively
 * by the untitled dock. Zero third-party icon libraries.
 *
 * Powered by a zero-dependency second-order spring physics rig (`springRig.ts`)
 * for interruptible anticipation -> impulse -> overshoot -> settle motion.
 * Strictly for Settings categories, navigation, menus, controls, and actions —
 * never used to replace or redraw real Windows application icons.
 */
interface UiIconProps {
  size?: number;
}

function useSpringRig(rigName: keyof typeof UI_RIGS) {
  const ref = useRef<SVGSVGElement | null>(null);
  useEffect(() => {
    const svg = ref.current;
    const def = UI_RIGS[rigName];
    if (!svg || !def) return;
    const ctrl = new SpringRigController(svg, def);
    return () => ctrl.destroy();
  }, [rigName]);
  return ref;
}

const baseProps = (size: number) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  className: "ui-icon",
  "aria-hidden": true as const,
});

export const UiCloseIcon: FC<UiIconProps> = ({ size = 15 }) => {
  const ref = useSpringRig("close");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <g data-rig="a" style={{ transformOrigin: "50% 50%" }}>
        <path
          d="M6.5 6.5L17.5 17.5M17.5 6.5L6.5 17.5"
          stroke="currentColor"
          strokeWidth="1.95"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
};

export const UiSlidersIcon: FC<UiIconProps> = ({ size = 15 }) => {
  const ref = useSpringRig("sliders");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <path
        d="M4 6.5H20M4 12H20M4 17.5H20"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      <g data-rig="k1" style={{ transformOrigin: "33% 27%" }}>
        <circle
          cx="8"
          cy="6.5"
          r="2.15"
          fill="var(--icon-cutout-fill, var(--panel-bg))"
          stroke="currentColor"
          strokeWidth="1.65"
        />
      </g>
      <g data-rig="k2" style={{ transformOrigin: "67% 50%" }}>
        <circle
          cx="16"
          cy="12"
          r="2.15"
          fill="var(--icon-cutout-fill, var(--panel-bg))"
          stroke="currentColor"
          strokeWidth="1.65"
        />
      </g>
      <g data-rig="k3" style={{ transformOrigin: "42% 73%" }}>
        <circle
          cx="10"
          cy="17.5"
          r="2.15"
          fill="var(--icon-cutout-fill, var(--panel-bg))"
          stroke="currentColor"
          strokeWidth="1.65"
        />
      </g>
    </svg>
  );
};

export const UiAppsIcon: FC<UiIconProps> = ({ size = 15 }) => {
  const ref = useSpringRig("apps");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <g data-rig="base" style={{ transformOrigin: "42% 58%" }}>
        <rect x="4" y="4" width="6.4" height="6.4" rx="1.8" stroke="currentColor" strokeWidth="1.7" />
        <rect x="4" y="13.6" width="6.4" height="6.4" rx="1.8" stroke="currentColor" strokeWidth="1.7" />
        <rect x="13.6" y="13.6" width="6.4" height="6.4" rx="1.8" stroke="currentColor" strokeWidth="1.7" />
      </g>
      <g data-rig="tr" style={{ transformOrigin: "70% 30%" }}>
        <rect x="13.6" y="4" width="6.4" height="6.4" rx="1.8" stroke="currentColor" strokeWidth="1.7" />
      </g>
    </svg>
  );
};

export const UiAppearanceIcon: FC<UiIconProps> = ({ size = 14 }) => {
  const ref = useSpringRig("theme");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <g data-rig="body" style={{ transformOrigin: "50% 50%" }}>
        <circle cx="12" cy="12" r="7.5" stroke="currentColor" strokeWidth="1.75" />
        <path d="M12 4.5A7.5 7.5 0 0 1 12 19.5Z" fill="currentColor" />
      </g>
    </svg>
  );
};

export const UiPositionIcon: FC<UiIconProps> = ({ size = 14 }) => {
  const ref = useSpringRig("position");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <rect x="3.2" y="4.5" width="17.6" height="15" rx="3.4" stroke="currentColor" strokeWidth="1.7" />
      <g data-rig="pill" style={{ transformOrigin: "50% 66%" }}>
        <rect x="7.5" y="15.1" width="9" height="2.3" rx="1.15" fill="currentColor" />
      </g>
    </svg>
  );
};

export const UiBehaviorIcon: FC<UiIconProps> = ({ size = 14 }) => {
  const ref = useSpringRig("behavior");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <rect x="3" y="7" width="18" height="10" rx="5" stroke="currentColor" strokeWidth="1.7" />
      <g data-rig="dot" style={{ transformOrigin: "65% 50%" }}>
        <circle cx="15.5" cy="12" r="2.75" fill="currentColor" />
      </g>
    </svg>
  );
};

export const UiSystemIcon: FC<UiIconProps> = ({ size = 14 }) => {
  const ref = useSpringRig("power");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <g data-rig="ring" style={{ transformOrigin: "50% 62%" }}>
        <path
          d="M7.6 6.2A7.2 7.2 0 1 0 16.4 6.2"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
      </g>
      <g data-rig="stem" style={{ transformOrigin: "50% 34%" }}>
        <path
          d="M12 3.5V10.8"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
};

export const UiSearchIcon: FC<UiIconProps> = ({ size = 15 }) => {
  const ref = useSpringRig("search");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <g data-rig="glass" style={{ transformOrigin: "44% 44%" }}>
        <circle cx="10.6" cy="10.6" r="6" stroke="currentColor" strokeWidth="1.75" />
        <path d="M15.1 15.1L19.8 19.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </g>
    </svg>
  );
};

export const UiPlusIcon: FC<UiIconProps> = ({ size = 15 }) => {
  const ref = useSpringRig("plus");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <g data-rig="body" style={{ transformOrigin: "50% 50%" }}>
        <path
          d="M12 5V19M5 12H19"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
};

export const UiBackIcon: FC<UiIconProps> = ({ size = 15 }) => {
  const ref = useSpringRig("back");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <g data-rig="arrow" style={{ transformOrigin: "50% 50%" }}>
        <path
          d="M14.5 5.5L8 12L14.5 18.5"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
};

export const UiTrashIcon: FC<UiIconProps> = ({ size = 15 }) => {
  const ref = useSpringRig("trash");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <g data-rig="body" style={{ transformOrigin: "50% 84%" }}>
        <path
          d="M6.4 7.2L7.3 18.2C7.4 19.25 8.28 20.05 9.33 20.05H14.67C15.72 20.05 16.6 19.25 16.7 18.2L17.6 7.2"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <g data-rig="lid" style={{ transformOrigin: "19% 30%" }}>
        <path
          d="M4.5 7.2H19.5M9.1 7.2V5.2C9.1 4.65 9.55 4.2 10.1 4.2H13.9C14.45 4.2 14.9 4.65 14.9 5.2V7.2"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
};

export const UiFolderOpenIcon: FC<UiIconProps> = ({ size = 15 }) => {
  const ref = useSpringRig("folder");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <g data-rig="back" style={{ transformOrigin: "50% 82%" }}>
        <path
          d="M3.5 6.8C3.5 5.6 4.48 4.6 5.7 4.6H9.5L11.4 6.8H18.3C19.52 6.8 20.5 7.78 20.5 9V17.2C20.5 18.42 19.52 19.4 18.3 19.4H5.7C4.48 19.4 3.5 18.42 3.5 17.2V6.8Z"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
      </g>
      <g data-rig="flap" style={{ transformOrigin: "50% 82%" }}>
        <path
          d="M3.5 10.4H20.5"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          opacity="0.7"
        />
      </g>
    </svg>
  );
};

export const UiOpenIcon: FC<UiIconProps> = ({ size = 15 }) => {
  const ref = useSpringRig("open");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <g data-rig="frame" style={{ transformOrigin: "45% 58%" }}>
        <path
          d="M10 5.5H5.8C4.8 5.5 4 6.3 4 7.3V18.2C4 19.2 4.8 20 5.8 20H16.7C17.7 20 18.5 19.2 18.5 18.2V14"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </g>
      <g data-rig="arrow" style={{ transformOrigin: "68% 32%" }}>
        <path
          d="M14.2 4H20V9.8M20 4L11.4 12.6"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
};

export const UiThemeIcon: FC<UiIconProps> = ({ size = 15 }) => (
  <UiAppearanceIcon size={size} />
);

export const UiEyeIcon: FC<UiIconProps> = ({ size = 15 }) => {
  const ref = useSpringRig("eye");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <g data-rig="lid" style={{ transformOrigin: "50% 50%" }}>
        <path
          d="M3.2 12C5.2 8.1 8.3 6 12 6C15.7 6 18.8 8.1 20.8 12C18.8 15.9 15.7 18 12 18C8.3 18 5.2 15.9 3.2 12Z"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
      </g>
      <g data-rig="iris" style={{ transformOrigin: "50% 50%" }}>
        <circle cx="12" cy="12" r="2.45" stroke="currentColor" strokeWidth="1.7" />
      </g>
    </svg>
  );
};

export const UiPowerIcon: FC<UiIconProps> = ({ size = 15 }) => (
  <UiSystemIcon size={size} />
);

export const UiRestoreIcon: FC<UiIconProps> = ({ size = 15 }) => {
  const ref = useSpringRig("restore");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <g data-rig="spin" style={{ transformOrigin: "50% 50%" }}>
        <path
          d="M5.1 12A7 7 0 1 0 7.1 7.05L4.4 9.7"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M4.4 5.4V9.7H8.7"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
};

export const UiGripIcon: FC = () => (
  <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true">
    <circle cx="2.5" cy="2.5" r="1.15" />
    <circle cx="7.5" cy="2.5" r="1.15" />
    <circle cx="2.5" cy="7" r="1.15" />
    <circle cx="7.5" cy="7" r="1.15" />
    <circle cx="2.5" cy="11.5" r="1.15" />
    <circle cx="7.5" cy="11.5" r="1.15" />
  </svg>
);

export const UiCheckIcon: FC<UiIconProps> = ({ size = 14 }) => {
  const ref = useSpringRig("check");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <g data-rig="mark" style={{ transformOrigin: "44% 66%" }}>
        <path
          d="M5 12.6L9.8 17.2L19.2 7.2"
          stroke="currentColor"
          strokeWidth="2.05"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  );
};

export const UiBringFrontIcon: FC<UiIconProps> = ({ size = 15 }) => {
  const ref = useSpringRig("front");
  return (
    <svg ref={ref} {...baseProps(size)}>
      <g data-rig="back" style={{ transformOrigin: "40% 60%" }}>
        <rect
          x="4"
          y="8.4"
          width="10.8"
          height="10.8"
          rx="2.4"
          stroke="currentColor"
          strokeWidth="1.6"
          opacity="0.48"
        />
      </g>
      <g data-rig="top" style={{ transformOrigin: "62% 40%" }}>
        <rect
          x="9.2"
          y="4.4"
          width="10.8"
          height="10.8"
          rx="2.4"
          fill="var(--icon-cutout-fill, var(--panel-bg))"
          stroke="currentColor"
          strokeWidth="1.7"
        />
      </g>
    </svg>
  );
};
