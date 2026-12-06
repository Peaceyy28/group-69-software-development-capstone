import { useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { Alert, Box, Button, Paper, Stack, Typography } from '@mui/material';
import { joinWaitlist } from '../api/api.js';
import Checkout from '../components/Checkout.jsx';
import TicketForm from '../components/TicketForm.jsx';
import { useAuth } from '../auth/AuthContext.jsx';
import { useEvent } from '../hooks/useEvent.js';
import { formatDate, formatMoney } from '../lib/format.js';

export default function EventPage() {
  const { id } = useParams();
  const { event, status } = useEvent(id);
  const { user } = useAuth();
  const [booking, setBooking] = useState(null);
  const [waitlistMsg, setWaitlistMsg] = useState(null);
  const [waitlistErr, setWaitlistErr] = useState(null);
  const [joiningId, setJoiningId] = useState(null);

  if (status === 'loading') return <Typography role="status">Loading event…</Typography>;
  if (status === 'notfound') return <Alert severity="warning">That event does not exist.</Alert>;
  if (status === 'error') return <Alert severity="error">Could not load this event. Please try again.</Alert>;

  const soldOutTiers = (event.tiers ?? []).filter((t) => t.seatsLeft === 0);

  async function handleJoinWaitlist(tierId) {
    setWaitlistMsg(null);
    setWaitlistErr(null);
    setJoiningId(tierId);
    try {
      await joinWaitlist({ tierId, quantity: 1 });
      setWaitlistMsg('You are on the waitlist! Check My Tickets to see when a seat is offered.');
    } catch (err) {
      setWaitlistErr(err.message);
    } finally {
      setJoiningId(null);
    }
  }

  return (
    <Stack spacing={3}>
      <Button component={RouterLink} to="/" sx={{ alignSelf: 'flex-start' }}>
        ← All events
      </Button>
      <Box>
        <Typography variant="h4" component="h1">
          {event.title}
        </Typography>
        <Typography color="text.secondary">
          {event.venue}, {event.city} · {formatDate(event.startsAt)}
        </Typography>
      </Box>

      {!user ? (
        <Alert
          severity="info"
          action={<Button color="inherit" component={RouterLink} to="/login" state={{ from: `/events/${id}` }}>Log in to book</Button>}
        >
          Log in or create an account to buy tickets.
        </Alert>
      ) : user.role !== 'attendee' ? (
        <Alert severity="info">You are logged in as {user.role}. Only attendee accounts can buy tickets.</Alert>
      ) : booking ? (
        <Checkout booking={booking} event={event} onRestart={() => setBooking(null)} />
      ) : (
        <>
          <TicketForm event={event} onBooked={setBooking} />

          {soldOutTiers.length > 0 && (
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack spacing={2}>
                <Typography variant="h6">Sold-out tiers — Join the waitlist</Typography>
                {waitlistMsg && <Alert severity="success">{waitlistMsg}</Alert>}
                {waitlistErr && <Alert severity="error">{waitlistErr}</Alert>}
                {soldOutTiers.map((tier) => (
                  <Stack key={tier.id} direction="row" spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                    <Typography>
                      <strong>{tier.name}</strong> · {formatMoney(tier.priceCents)} (Sold out)
                    </Typography>
                    <Button
                      variant="outlined"
                      disabled={joiningId === tier.id}
                      onClick={() => handleJoinWaitlist(tier.id)}
                    >
                      {joiningId === tier.id ? 'Joining…' : 'Join waitlist'}
                    </Button>
                  </Stack>
                ))}
              </Stack>
            </Paper>
          )}
        </>
      )}
    </Stack>
  );
}