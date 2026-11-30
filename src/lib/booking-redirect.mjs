// TidyCal's documented embed completion event:
// https://help.tidycal.com/article/141-embeding-tidycal-on-your-site
// Only the calendar embedded on this campaign page may trigger navigation.
export function initBookingRedirect(slot, target = window, { redirect = true } = {}) {
  let completed = false;
  target.addEventListener('message', event => {
    const frame = slot.querySelector('iframe');
    if (completed || event.origin !== 'https://tidycal.com' || !frame?.contentWindow || event.source !== frame.contentWindow) return;
    const booking = event.data?.data?.booking;
    if (event.data?.event !== 'bookingComplete' || !booking || !['string', 'number'].includes(typeof booking.id) || !String(booking.id).trim()) return;
    if (String(booking.booking_type_id) !== '1656759') return;
    completed = true;
    // Reuse the configured conversion goal, with a separate form classification.
    // Never send booking IDs, dates, email addresses, or other attendee details.
    let finished = false;
    let timer;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (timer) target.clearTimeout(timer);
      if (redirect) target.location.assign('/');
    };
    if (typeof target.plausible !== 'function') { finish(); return; }
    // Give analytics a chance to send before the landing page returns home.
    // A blocked or queued tracker must never prevent the visitor from continuing.
    if (redirect) timer = target.setTimeout(finish, 1000);
    try {
      target.plausible('Lead Submitted', { props: { form: 'tidycal-booking' }, callback: finish });
    } catch { finish(); }
  });
}
