import { Box } from "@mui/material";

export default function Logo() {
  return (
    <Box
      sx={{
        position: "relative",
        display: "flex",
        width: 36,
        height: 36,
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: "50%",
        border: 1,
        borderColor: "divider",
        backgroundColor: "background.paper",
      }}
    >
      <Box
        sx={{
          position: "absolute",
          height: "1px",
          width: 20,
          transform: "rotate(-45deg)",
          backgroundColor: "primary.main",
          opacity: 0.8,
        }}
      />
      <Box
        sx={{
          position: "absolute",
          height: "1px",
          width: 20,
          transform: "rotate(45deg)",
          backgroundColor: "text.secondary",
          opacity: 0.55,
        }}
      />
      <Box
        sx={{
          width: 6,
          height: 6,
          borderRadius: "50%",
          backgroundColor: "text.primary",
        }}
      />
    </Box>
  );
}
