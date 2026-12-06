import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, Box, Button, Chip, Divider, Paper, Stack, Typography } from '@mui/material';
import {
  acceptWaitlistOffer,
  cancelBooking,
  listMyBookings,
  listMyWaitlist,
  previewRefund,
} from '../api/api.js';
import { formatDate, formatMoney } from '../lib/format.js';
import { qrToDataUrl } from '../lib/qr.js';

const STATUS_COLOR = {
  paid: 'success',
  checked_in: 'success',
  pending: 'warning',
  cancelled: 'default',
  refunded: 'default',
  expired: 'default',
};

const WAITLIST_COLOR = {
  offered: 'warning',
  accepted: 'success',
  waiting: 'info',
  expired: 'default',
};

export default function MyTickets() {
  const [bookings, setBookings] = useState([]);
  const [waitlist, setWaitlist] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [refundPreview, setRefundPreview] = useState(null);
  const [busyRef, setBusyRef] = useState(null);

  async function loadAll() {
    try {
      const [bData, wData] = await Promise.all([listMyBookings(), listMyWaitlist()]);
      const bList = bData.bookings ?? [];
      setBookings(bList);
      setWaitlist(wData.entries ?? []);
      setStatus(bList.length ? 'ready' : 'empty');
    } catch (err) {
      setError(err.message);
      setStatus('error');
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleStartCancel(booking) {
    setActionError('');
    setActionSuccess('');
    if (booking.status === 'pending') {
      return handleConfirmCancel(booking.reference);
    }
    setBusyRef(booking.reference);
    try {
      const preview = await previewRefund(booking.reference);
      setRefundPreview({ reference: booking.reference, ...preview });
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyRef(null);
    }
  }

  async function handleConfirmCancel(reference) {
    setActionError('');
    setActionSuccess('');
    setBusyRef(reference);
    try {
      const result = await cancelBooking(reference);
      setRefundPreview(null);
      setActionSuccess(
        result.status === 'refunded'
          ? `Booking ${reference} cancelled. Refund: ${formatMoney(result.refundCents ?? 0)}.` : `Booking ${reference} cancelled.`,
      );
      await loadAll();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyRef(null);
    }
  }

  async function handleAcceptOffer(entryId) {
    setActionError('');
    setActionSuccess('');
    setBusyRef(entryId);
    try {
      const booking = await acceptWaitlistOffer(entryId);
      setActionSuccess(`Offer accepted! Pending booking ${booking.reference} created.`);
      await loadAll();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusyRef(null);
    }
  }

  return (
    <Stack spacing={3}>
      <Typography variant="h4" component="h1">
        My tickets
      </Typography>

      {actionError && <Alert severity="error">{actionError}</Alert>}
      {actionSuccess && <Alert severity="success">{actionSuccess}</Alert>}

      {status === 'loading' && <Typography role="status">Loading your tickets…</Typography>}
      {status === 'error' && <Alert severity="error">Could not load your tickets. {error}</Alert>}
      {status === 'empty' && (
        <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
          <Typography role="status">You have no tickets yet.</Typography>
          <Button component={RouterLink} to="/" variant="contained">
            Find an event
          </Button>
        </Stack>
      )}

      {status === 'ready' && (
        <Stack component="ul" spacing={2} sx={{ listStyle: 'none', p: 0, m: 0 }}>
          {bookings.map((b) => (
            <Paper key={b.reference} component="li" variant="outlined" sx={{ p: 2 }}>
              <Stack spacing={1.5}>
                <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <Typography variant="h6" component="h2">
                      {b.event.title}
                    </Typography>
                    <Typography color="text.secondary">
                      {b.event.venue}, {b.event.city} · {formatDate(b.event.startsAt)}
                    </Typography>
                    <Typography sx={{ mt: 1 }}>
                      {b.quantity} × {b.tierName} · {formatMoney(b.amountCents)}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Reference <strong>{b.reference}</strong>
                      {b.status === 'refunded' && b.refundCents != null && (
                        <> · Refunded <strong>{formatMoney(b.refundCents)}</strong></>
                      )}
                    </Typography>
                  </div>
                  <Stack spacing={1} sx={{ alignItems: 'flex-end' }}>
                    <Chip label={b.status} color={STATUS_COLOR[b.status] ?? 'default'} size="small" />
                    {(b.status === 'pending' || b.status === 'paid') && (
                      <Button
                        size="small"
                        color="error"
                        variant="outlined"
                        disabled={busyRef === b.reference}
                        onClick={() => handleStartCancel(b)}
                      >
                        Cancel
                      </Button>
                    )}
                  </Stack>
                </Stack>

                {refundPreview?.reference === b.reference && (
                  <Alert
                    severity="warning"
                    action={
                      <Stack direction="row" spacing={1}>
                        <Button size="small" color="inherit" onClick={() => setRefundPreview(null)}>
                          Keep
                        </Button>
                        <Button
                          size="small"
                          color="error"
                          variant="contained"
                          disabled={busyRef === b.reference}
                          onClick={() => handleConfirmCancel(b.reference)}
                        >
                          Confirm cancel
                        </Button>
                      </Stack>
                    }
                  >
                    Cancelling now gives a <strong>{refundPreview.percent}%</strong> refund ({formatMoney(refundPreview.refundCents)}).
                  </Alert>
                )}

                {b.ticketToken && (b.status === 'paid' || b.status === 'checked_in') && (
                  <>
                    <Divider />
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
                      <Box
                        component="img"
                        src={qrToDataUrl(b.ticketToken, 140)}
                        alt={`QR code for booking ${b.reference}`}
                        sx={{ width: 140, height: 140, borderRadius: 1, border: '1px solid #E2E8F0' }}
                      />
                      <Stack spacing={1} sx={{ minWidth: 0, flex: 1 }}>
                        <Typography variant="subtitle2">Digital Entry Pass (Signed QR)</Typography>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ wordBreak: 'break-all', fontFamily: 'monospace' }}
                        >
                          {b.ticketToken}
                        </Typography>
                        <Button
                          size="small"
                          variant="outlined"
                          sx={{ alignSelf: 'flex-start' }}
                          onClick={async () => {
                            await navigator.clipboard.writeText(b.ticketToken);
                            setActionSuccess(`Copied ticket code for ${b.reference}`);
                          }}
                        >
                          Copy ticket code
                        </Button>
                      </Stack>
                    </Stack>
                  </>
                )}
              </Stack>
            </Paper>
          ))}
        </Stack>
      )}

      {waitlist.length > 0 && (
        <>
          <Divider />
          <Typography variant="h5" component="h2">
            My waitlist
          </Typography>
          <Stack component="ul" spacing={2} sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {waitlist.map((entry) => (
              <Paper key={entry.id} component="li" variant="outlined" sx={{ p: 2 }}>
                <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <Typography variant="subtitle1">
                      Tier <strong>{entry.tierId}</strong> · {entry.quantity} seat(s)
                    </Typography>
                    {entry.status === 'offered' && entry.offerExpiresAt && (
                      <Typography variant="body2" color="text.secondary">
                        Offer expires at {formatDate(entry.offerExpiresAt)}
                      </Typography>
                    )}
                  </div>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <Chip label={entry.status} color={WAITLIST_COLOR[entry.status] ?? 'default'} size="small" />
                    {entry.status === 'offered' && (
                      <Button
                        size="small"
                        variant="contained"
                        disabled={busyRef === entry.id}
                        onClick={() => handleAcceptOffer(entry.id)}
                      >
                        Accept offer
                      </Button>
                    )}
                  </Stack>
                </Stack>
              </Paper>
            ))}
          </Stack>
        </>
      )}
    </Stack>
  );
}