import React from "react";
import { Box, Button, Paper, Typography } from "@material-ui/core";
import RefreshIcon from "@material-ui/icons/Refresh";

class TicketErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: "", componentStack: "" };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || String(error || "Error desconocido"),
    };
  }

  componentDidCatch(error, errorInfo) {
    console.error("[TicketErrorBoundary]", error, errorInfo?.componentStack);
    const stackLines = (errorInfo?.componentStack || "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 4)
      .join(" → ");
    this.setState({ componentStack: stackLines });
  }

  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: "", componentStack: "" });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: "", componentStack: "" });
  };

  render() {
    if (this.state.hasError) {
      return (
        <Paper
          square
          variant="outlined"
          style={{
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
          }}
        >
          <Box textAlign="center" maxWidth={420}>
            <Typography variant="subtitle1" gutterBottom style={{ fontWeight: 600 }}>
              No se pudo mostrar esta conversación
            </Typography>
            <Typography variant="body2" color="textSecondary" style={{ marginBottom: 12 }}>
              Ocurrió un error temporal al renderizar el chat.
            </Typography>
            {this.state.errorMessage && (
              <Typography
                variant="caption"
                component="div"
                style={{
                  marginBottom: 14,
                  padding: "6px 10px",
                  borderRadius: 6,
                  backgroundColor: "rgba(239, 68, 68, 0.08)",
                  color: "#dc2626",
                  fontFamily: "monospace",
                  wordBreak: "break-word",
                }}
              >
                {this.state.errorMessage}
                {this.state.componentStack ? `\n(${this.state.componentStack})` : ""}
              </Typography>
            )}
            <Button
              variant="contained"
              color="primary"
              size="small"
              startIcon={<RefreshIcon />}
              onClick={this.handleRetry}
            >
              Reintentar
            </Button>
          </Box>
        </Paper>
      );
    }

    return this.props.children;
  }
}

export default TicketErrorBoundary;
