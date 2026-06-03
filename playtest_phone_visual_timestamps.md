# playtest.mov Phone Visual Timeline

Analysis scope: right-side phone only, using crop `x=1540, y=30, w=620, h=1500`
from the 2190x1556 video frame. Timestamps are approximate and formatted as
`MM:SS.xx`.

## Timeline

| Time | Status | Phone visual |
| --- | --- | --- |
| 00:00.00-01:16.30 | static | iPhone home screen. |
| 01:16.30-01:16.67 | changing | Development folder opens. |
| 01:16.67-01:29.31 | static | Development folder open. |
| 01:29.31-01:32.93 | changing | TestFlight launches; folder gives way to black/loading, then the Apps list. |
| 01:32.93-01:44.70 | static | TestFlight Apps list with Aces, Daily Reward, and Sweeps Night. |
| 01:44.70 | brief change | Tap/press feedback on the Aces row/Open button; returns to the TestFlight list. |
| 01:50.65 | brief change | Another short tap/press feedback on the Aces row/Open button. |
| 01:50.65-02:17.51 | static | TestFlight Apps list remains on screen. |
| 02:17.51-02:18.61 | changing | Aces opens; app launch background and tracking permission prompt appear. |
| 02:18.61-02:35.68 | static | iOS tracking permission prompt over Aces launch background. |
| 02:35.68-02:36.95 | changing | Allow is tapped; permission prompt dismisses and the Aces title screen appears. |
| 02:36.95-02:53.95 | static | Aces title screen with Start button. |
| 02:53.95-02:55.52 | changing | Start is tapped; screen transitions to deck selection. |
| 02:55.52-03:10.94 | static | Choose a Deck screen with three deck choices. |
| 03:10.94-03:12.81 | changing | Deck is selected; tutorial modal animates in. |
| 03:12.81-03:13.98 | static | Tutorial modal: Connect 3 matching cards, initial card layout. |
| 03:13.98-03:16.14 | changing | Tutorial card layout changes to the next matching-card example. |
| 03:16.14-03:17.30 | static | Tutorial modal holding the updated matching-card layout. |
| 03:17.30-03:17.80 | changing | Tutorial advances to another card example. |
| 03:17.80-03:19.06 | static | Tutorial modal with a single-card example. |
| 03:19.06-03:20.63 | changing | Tutorial advances to the next card example. |
| 03:20.63-03:21.80 | static | Tutorial modal with the next single-card layout. |
| 03:21.80-03:23.97 | changing | Tutorial advances; matching-card example changes again. |
| 03:23.97-03:25.08 | static | Tutorial modal holding the updated example. |
| 03:25.08-03:25.66 | changing | Tutorial advances to another single-card example. |
| 03:25.66-03:26.85 | static | Tutorial modal holding that single-card example. |
| 03:26.85-03:29.31 | changing | Tutorial switches to Make runs of the same suit / Deal It prompt. |
| 03:29.31-03:30.11 | static | Make runs of the same suit tutorial prompt. |
| 03:30.11-03:30.36 | changing | Tutorial closes; gameplay board appears. |
| 03:30.36-04:21.81 | static | Gameplay board with card grid and bottom card tray. |
| 04:21.81-04:22.21 | changing | In-game card/card-tray visual changes. |
| 04:22.21-04:30.00 | static | Gameplay board after the card change. |

## Notes

- The two single-frame changes around 01:44.70 and 01:50.65 look like tap or
  cursor feedback rather than new durable phone states.
- The detector found one tiny extra blip around 04:22.63, but it appears to be
  part of the same in-game card/tray change, so it is grouped with the
  04:21.81-04:22.21 interval above.
