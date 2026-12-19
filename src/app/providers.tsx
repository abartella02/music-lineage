"use client";

import "@ant-design/v5-patch-for-react-19";
import type { ReactNode } from "react";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { ConfigProvider, theme } from "antd";
import type { ThemeConfig } from "antd";

/**
 * The control-room theme. Cyan is the live/action colour, amber marks the
 * starting terminal, and everything else is a low-saturation slate so the
 * influence graph stays the brightest thing on screen.
 */
const controlRoom: ThemeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    colorPrimary: "#38d6d0",
    colorInfo: "#38d6d0",
    colorSuccess: "#57d9a3",
    colorWarning: "#f5a524",
    colorError: "#ff6b6b",
    colorBgBase: "#0b1220",
    colorBgContainer: "#101a2c",
    colorBgElevated: "#132039",
    colorBgLayout: "#0b1220",
    colorBgSpotlight: "#16233a",
    colorBorder: "#22314b",
    colorBorderSecondary: "#1a2740",
    colorText: "#e8eef8",
    colorTextSecondary: "#a7b6cd",
    colorTextTertiary: "#7d8ea9",
    colorTextQuaternary: "#586a86",
    borderRadius: 4,
    borderRadiusLG: 6,
    borderRadiusSM: 3,
    controlHeight: 34,
    fontSize: 13,
    fontFamily:
      '"Bahnschrift", "DIN Alternate", "Segoe UI", system-ui, -apple-system, Roboto, sans-serif',
    fontFamilyCode:
      '"Cascadia Mono", "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace',
    lineWidth: 1,
    wireframe: false,
    boxShadow: "0 18px 48px rgba(0, 0, 0, 0.45)",
    boxShadowSecondary: "0 10px 30px rgba(0, 0, 0, 0.40)",
  },
  components: {
    Button: {
      fontWeight: 600,
      primaryShadow: "none",
      defaultShadow: "none",
      dangerShadow: "none",
      defaultBg: "rgba(16, 26, 44, 0.65)",
      defaultColor: "#dbe5f3",
      defaultBorderColor: "#26395a",
      defaultHoverBg: "#16233a",
      defaultHoverColor: "#e8eef8",
      defaultHoverBorderColor: "#38d6d0",
    },
    Segmented: {
      trackBg: "#0a1322",
      trackPadding: 2,
      itemColor: "#8b9bb4",
      itemHoverColor: "#e8eef8",
      itemHoverBg: "#132039",
      itemSelectedBg: "#1b2c49",
      itemSelectedColor: "#e8eef8",
    },
    Input: {
      paddingInline: 12,
      activeBg: "#0a1424",
      hoverBg: "#0a1424",
      activeBorderColor: "#38d6d0",
      hoverBorderColor: "#2c4568",
      activeShadow: "0 0 0 2px rgba(56, 214, 208, 0.12)",
    },
    Modal: {
      contentBg: "#101a2c",
      headerBg: "#101a2c",
      footerBg: "transparent",
      titleColor: "#e8eef8",
      titleFontSize: 20,
    },
    Tag: {
      defaultBg: "#0d182a",
      defaultColor: "#a7b6cd",
    },
    Layout: {
      bodyBg: "#0b1220",
      headerBg: "#0b1220",
      siderBg: "#0b1220",
      footerBg: "#0b1220",
      headerHeight: "auto",
      headerPadding: 0,
    },
    Breadcrumb: {
      itemColor: "#7d8ea9",
      lastItemColor: "#e8eef8",
      linkColor: "#a7b6cd",
      linkHoverColor: "#38d6d0",
      separatorColor: "#3a4d68",
    },
    Spin: {
      colorPrimary: "#38d6d0",
    },
  },
};

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <AntdRegistry>
      <ConfigProvider theme={controlRoom} wave={{ disabled: true }}>
        {children}
      </ConfigProvider>
    </AntdRegistry>
  );
}
