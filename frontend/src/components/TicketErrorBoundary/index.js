import React from "react";
import { Box, Button, Paper, Typography } from "@material-ui/core";
import RefreshIcon from "@material-ui/icons/Refresh";

class TicketErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false });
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
          <Box textAlign="center" maxWidth={340}>
            <Typography variant="subtitle1" gutterBottom style={{ fontWeight: 600 }}>
              No se pudo mostrar esta conversación
            </Typography>
            <Typography variant="body2" color="textSecondary" style={{ marginBottom: 16 }}>
              Ocurrió un error temporal al renderizar el chat.
            </Typography>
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
