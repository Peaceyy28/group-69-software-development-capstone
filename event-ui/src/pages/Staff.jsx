import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { checkIn, listEvents } from '../api/api.js';
import { formatDate } from '../lib/format.js';

export default function Staff() {
  const [events, setEvents] = useState([]);
  const [eventId, setEventId] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    listEvents({ limit: 50 })
      .then((data) => {
        const list = data.events ?? [];
        setEvents(list);
        if (list.length > 0) setEventId(list[0].id);
      })
      .catch((err) => setError(err.message));
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!eventId || !token.trim()) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const res = await checkIn({ eventId, token: token.trim() });
      setResult(res.booking ?? res);
      setToken('');
    } catch (err) {
      setError(`${err.code || 'REJECTED'}: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Stack spacing={3}>
      <Typography variant="h4" component="h1">
        Staff Check-In
      </Typography>

      <Paper variant="outlined" sx={{ p: 3 }}>
        <Stack component="form" onSubmit={handleSubmit} spacing={2.5}>
          <FormControl fullWidth required>
            <InputLabel id="staff-event-label">Event</InputLabel>
            <Select
              labelId="staff-event-label"
              label="Event"
              value={eventId}
              onChange={(e) => setEventId(e.target.value)}
            >
              {events.map((ev) => (
                <MenuItem key={ev.id} value={ev.id}>
                  {ev.title} ({ev.city})
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          <TextField
            label="Ticket QR Code / Signed Token"
            placeholder="Paste signed ticket token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            required
            fullWidth
          />

          <Button type="submit" variant="contained" size="large" disabled={busy || !eventId || !token.trim()}>
            {busy ? 'Verifying…' : 'Verify & Check In'}
          </Button>
        </Stack>
      </Paper>

      {error && <Alert severity="error">{error}</Alert>}

      {result && (
        <Alert severity="success">
          <strong>Admitted!</strong> Reference <strong>{result.reference}</strong> · Quantity: {result.quantity}
          {result.checkedInAt && <> · Checked in at {formatDate(result.checkedInAt)}</>}
        </Alert>
      )}
    </Stack>
  );
}