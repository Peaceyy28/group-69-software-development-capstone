import { createTheme } from '@mui/material/styles';

// Design tokens live here once. Components read them; they never hard-code colours.
export const theme = createTheme({
  palette: {
    primary: { main: '#1D4ED8', dark: '#1E3A8A', light: '#3B82F6' },
    secondary: { main: '#0284C7' },
    background: { default: '#F1F5F9', paper: '#FFFFFF' },
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    h4: { fontWeight: 800, letterSpacing: '-0.02em' },
    h6: { fontWeight: 700 },
  },
  components: {
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: { root: { textTransform: 'none', fontWeight: 700 } },
    },
    MuiPaper: {
      styleOverrides: {
        outlined: { borderColor: '#E2E8F0' },
      },
    },
  },
});