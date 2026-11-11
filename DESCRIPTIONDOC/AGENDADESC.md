Famora Agenda / Calendar — Google Calendar-inspired specification
Objective

Design and implement the Agenda section of Famora as a fully functional family calendar inspired by the interaction model and visual language of Google Calendar, while remaining distinctly Famora.

The goal is not to clone Google Calendar pixel-for-pixel. Reproduce its productivity principles:

Dense but readable information
Clear time grid
Fast event creation
Multiple calendars
Strong date navigation
Drag-and-drop scheduling
Contextual sidebars
Minimal visual noise
Excellent desktop/tablet experience
Responsive mobile experience
Real-time collaboration

The attached Google Calendar screenshot should be treated as a visual reference for layout and interaction, especially the Day view, left calendar sidebar, top navigation, Create button, mini-calendar, and time grid.

1. Main Agenda layout

Desktop should follow this general structure:

┌──────────────────────────────────────────────────────────────────────┐
│ ☰  Famora Agenda   Today   ‹ ›   August 25, 2026       🔍 ⚙  Day ▾ │
├──────────────┬───────────────────────────────────────────────────────┤
│              │                                                       │
│  + Create ▾  │                    TUE 25                             │
│              │                                                       │
│ Mini Calendar│  All-day / pending tasks                             │
│              │───────────────────────────────────────────────────────│
│ Search people│  8 AM                                                 │
│              │───────────────────────────────────────────────────────│
│ My calendars │  9 AM                                                 │
│ ☑ Family     │───────────────────────────────────────────────────────│
│ ☑ Birthdays  │ 10 AM                                                 │
│ ☑ Tasks      │                                                       │
│              │───────────────────────────────────────────────────────│
│ Other        │  ...                                                  │
│ calendars    │                                                       │
│              │  6 PM     ┌───────────────────────────────┐           │
│              │           │ Family Dinner                 │           │
│              │           │ 6:00 PM – 7:30 PM            │           │
│              │           └───────────────────────────────┘           │
└──────────────┴───────────────────────────────────────────────────────┘

The actual Famora sidebar should integrate with the global Famora sidebar system already specified.

Do not create a completely separate navigation architecture for Agenda.

2. Top toolbar

The top toolbar should be persistent.

Include:

Left
Sidebar toggle
Famora logo/name
Agenda
Today
Previous date button
Next date button
Current date range/title

Example:

☰  Famora
   Agenda

[Today]   ‹   ›   August 25, 2026

Clicking Today immediately returns to the current date.

Previous/next behavior depends on the selected view:

Day    → previous/next day
Week   → previous/next week
Month  → previous/next month
Year   → previous/next year

Google Calendar uses this same basic navigation principle.

3. View selector

Provide:

Day ▾

with:

Day
Week
Month
Year
Agenda / Schedule

Potentially later:

4 days
Custom range

Google supports Day, Week, Month, Year, Schedule and custom views.

Famora default

Desktop:

Day

Mobile:

Agenda / Schedule

because the time-grid becomes difficult to use on a small screen.

4. Left calendar panel

This is one of the most important Google Calendar-inspired elements.

Mini calendar

Show:

August 2026

‹              ›

S M T W T F S
26 27 28 29 30 31 1
2  3  4  5  6  7  8
...
23 24 [25] 26 27 28 29
30 31

The current day should have a clear visual indicator.

Clicking a date immediately navigates the main calendar to that date.

5. Family calendars

Instead of Google's "My calendars / Other calendars" terminology, use Famora terminology.

Family calendars
Family
Birthdays
Tasks
School
Work
...

Every calendar gets:

Name
Color
Visibility checkbox
Optional icon

Example:

☑ Family
☑ Birthdays
☑ Tasks
☑ School

Clicking the checkbox toggles visibility without deleting anything.

6. Personal vs family calendars

This is important for Famora.

There should be two conceptual categories:

Family calendars

Visible according to family permissions.

Examples:

Family
Family Events
Birthdays
Vacations
Family Tasks
Personal calendars

Owned by the individual user.

Examples:

Personal
School
Work
Private

Personal events must not automatically become visible to family members.

This is a privacy boundary.

7. Family calendar permissions

Unlike Google Calendar, Famora should simplify permissions around the family roles.

Family Member

By default:

View family events
Create family events
Edit events they created
Participate in events
Add comments
RSVP/respond where applicable
Parent / Co-Family Chief

Additional:

Edit family events
Delete family events
Manage family calendar settings
Manage calendar visibility
Family Chief / Family Manager

Additional:

Full family calendar administration
Delete any event
Manage calendar permissions
Create/delete family calendars
Configure calendar defaults
Hidden Admin

Exactly the existing Famora rule:

Has Family Manager permissions internally, but must never be displayed as Hidden Admin anywhere except their own Hidden Admin settings.

The Agenda must never expose that internal role.

8. Create button

Use the Google Calendar-style prominent:

+ Create

button.

Clicking it opens:

Create
├── Event
├── Task
├── Reminder / Note
└── Poll / Family activity

For the initial implementation, prioritize:

Event

Google supports creating an event either from the Create button or directly from an empty time slot.

9. Fast event creation

This is critical.

When the user clicks an empty time slot:

Click 18:00

open a compact event creation popover:

┌──────────────────────────────┐
│ Event                         │
│                              │
│ Title                        │
│ [Family dinner             ] │
│                              │
│ Aug 25 · 6:00 PM – 7:00 PM  │
│                              │
│ 📅 Family                    │
│ 📍 Location                  │
│                              │
│        More options          │
│                [Save]        │
└──────────────────────────────┘

Dragging vertically across time should create a longer event.

Google Calendar supports click-to-create and drag-to-select duration.

10. Full event editor

Clicking More options should open a full event editor.

Fields:

Basic
Event title
Start date
Start time
End date
End time
All-day toggle
Calendar
Color
Location
Location
Optional map/location information
People
Family members
Guests
Organizer
Description

Rich text / plain text description.

Recurrence
Doesn't repeat
Daily
Weekly
Monthly
Yearly
Custom

Google Calendar supports recurring events and all-day events.

Notifications

Examples:

10 minutes before
30 minutes before
1 hour before
1 day before
Custom
Attachments

Allow attaching:

Family files
Notebook pages
Images/documents

This should integrate with Famora Files rather than creating a second storage system.

Google Calendar events support attachments as well.

11. Event card

Events should look visually similar to Google Calendar's compact event blocks.

Example:

┌──────────────────────────────┐
│ Family Dinner                │
│ 6:00 PM – 7:30 PM            │
│ 👥 5 members                 │
└──────────────────────────────┘

Use the calendar's color as the visual accent.

Don't fill the entire event with extremely saturated colors.

Famora should use:

soft color + readable text + subtle border/accent

12. Event interaction

Click:

Open event details

Double click:

Edit event

Drag:

Move event

Drag bottom edge:

Change duration

Right click / long press:

Open
Edit
Duplicate
Move to calendar
Change color
Add people
Add attachment
Copy event link
Create similar event
Delete

For destructive actions:

Delete event?
[Cancel] [Delete]
13. Recurring-event deletion/edit behavior

When modifying a recurring event:

This event repeats.

What do you want to change?

○ This event
○ This and following events
○ All events

Same principle when deleting.

This is important for a real calendar implementation.

14. All-day area

At the top of Day/Week views:

ALL DAY
────────────────────────────────────
🎂 Michael's Birthday
🏖 Family Vacation
✓ Submit school forms

All-day events should appear above the hourly grid.

Google Calendar uses a dedicated all-day area above the time grid.

15. Current-time indicator

When viewing today:

──────────────●────────────────
              2:34 PM

Use the current-time line.

It should update automatically.

Do not display it on historical/future dates.

16. Pending Tasks integration

Famora's Tasks should integrate directly into Agenda.

Example:

────────────────────────────────
✓ 2 pending tasks
────────────────────────────────

Tasks with dates/times should appear in the calendar.

Google Calendar similarly integrates Tasks with calendar dates.

Famora should go further:

Clicking a task opens the Task details.

Completing it from Agenda should immediately update Tasks.

17. Agenda / Schedule view

Provide a chronological list:

Tuesday, August 25

All day
🎂 Michael's Birthday

6:00 PM
Family Dinner
6:00 PM – 7:30 PM
Family

8:30 PM
Movie Night
8:30 PM – 10:30 PM
Family

Wednesday, August 26

9:00 AM
Doctor appointment

This should be especially good on mobile.

Google's Agenda/Schedule concept lists events chronologically rather than displaying time blocks.

18. Week view

Week view:

        MON     TUE     WED     THU     FRI
8 AM
9 AM
10 AM
11 AM
...
6 PM       █████
           Dinner

Events should be positioned according to their exact start/end times.

Overlapping events should intelligently share horizontal space.

19. Month view

Month view should prioritize:

Event density
Date visibility
Quick navigation

Example:

MON       TUE       WED       THU
          25
          • Dinner
          • Birthday
26        27        28
• School

Don't make events unreadably tiny.

If too many events exist:

+ 4 more

Clicking opens the day's events.

20. Realtime

This is especially important because Famora is a family collaboration platform.

Use Supabase Realtime.

If Lisa creates:

Family Dinner
18:00

Mateo's Agenda should update automatically.

No refresh.

Realtime should handle:

Event creation
Event edits
Event deletion
Calendar creation/deletion
Task changes
RSVP/status changes
Comments if implemented
Notifications

Use the same realtime architectural principles already established for Family Chat.

21. Optimistic UI

When a member creates an event:

Click Save
     ↓
Event immediately appears
     ↓
Server mutation
     ↓
Realtime confirmation

Don't make users wait for a full refetch.

If the mutation fails:

Event disappears / rolls back
+
Error notification
22. Conflict handling

Two family members may edit the same event.

Example:

Lisa → changes event to 6 PM

Mateo → changes same event to 7 PM

Don't silently overwrite changes.

At minimum:

Server-side updated timestamp
Detect stale updates
Return conflict
Ask the user whether to overwrite/reload

Eventually:

"Lisa updated this event 10 seconds ago."
[Keep theirs] [Use mine]
23. Calendar search

Global Ctrl/Cmd + K should be able to search:

Event titles
Descriptions
Locations
People
Calendars

Example:

Search "birthday"

🎂 Michael's Birthday
August 25

🎂 Esther's Birthday
September 14
24. Event notifications

Integrate with Famora Notifications.

Examples:

🔔 Family Dinner starts in 30 minutes

🔔 Lisa changed "Family Vacation"

🔔 Mateo invited you to "Movie Night"

Notification preferences should be user-configurable.

25. RSVP / attendance

For events involving family members:

Are you attending?

[✓ Yes] [Maybe] [✕ No]

Event organizer sees:

Attending
✓ Lisa
✓ Mateo
✓ Esther

Maybe
? Michael

Not attending
✕ Gabriel

This is a particularly useful family-specific improvement over simply copying Google Calendar.

26. Family-specific event features

Add features that Google Calendar doesn't need to emphasize because Famora is specifically for families.

Family event checklist
Family picnic

☑ Buy food
☐ Bring chairs
☐ Pack games
☐ Bring sunscreen
Event comments
Lisa:
I'll bring drinks.

Mateo:
I'll bring the chairs.
Event attachments
📎 picnic-location.pdf
📷 location.jpg
Event chat shortcut
💬 Open event chat

This can eventually connect to Family Chat.

27. Birthdays

Create a special Birthday calendar.

Members' birthdays can automatically appear:

🎂 Michael's Birthday

But birthday information must respect each user's privacy settings.

A user should be able to choose:

Birthday visibility:
○ Family
○ Selected members
○ Nobody
28. Family holidays

Optional:

Family Holidays

This can contain:

Family-defined holidays
Important anniversaries
Family traditions
Annual events
29. Calendar management

Add:

Settings → Calendars

Users can:

Create personal calendar
Rename calendar
Change color
Hide calendar
Set default calendar

Chief/Co-Chief can additionally manage family calendars.

30. Mobile design

Do not simply shrink the desktop calendar.

Mobile should prioritize:

┌─────────────────────┐
│ Agenda       🔍  ⋮  │
│                     │
│ <  Aug 25  >        │
│                     │
│ Tue, Aug 25         │
│                     │
│ ALL DAY             │
│ 🎂 Birthday         │
│                     │
│ 6:00 PM             │
│ Family Dinner       │
│                     │
│ 8:30 PM             │
│ Movie Night         │
│                     │
│                 +   │
└─────────────────────┘

Bottom navigation remains the existing Famora mobile navigation.

31. Keyboard shortcuts

Desktop should eventually support:

T       → Today
C       → Create event
←/→     → Previous/next period
1       → Day
2       → Week
3       → Month
4       → Year
5       → Agenda
Ctrl/Cmd + K → Global search
Esc     → Close dialog/popover

Make shortcuts discoverable rather than mandatory.

32. Accessibility

Must support:

Keyboard navigation
Focus states
ARIA labels
Screen-reader-friendly event information
High contrast
Reduced motion
Proper dialog semantics
Keyboard-accessible event creation
Non-color-dependent calendar identification

Never rely solely on calendar colors to communicate meaning.

33. Permissions and security

Every operation must be checked server-side.

Never rely on:

hidden button
disabled button
client role

for authorization.

Server must verify:

Authenticated user
        ↓
Active Famora membership
        ↓
Calendar access
        ↓
Event permission
        ↓
Mutation

RLS must prevent cross-family access.

Especially verify:

Family A member
      ❌
Family B calendar/event
34. Hidden Admin requirement

This must be explicitly tested.

Internally:

internalRole = HIDDEN_ADMIN

may grant administrative permissions.

But the Agenda UI must never expose this role.

Anywhere a role is displayed:

Member

not:

Hidden Admin
Admin
Family Manager

unless the user is viewing their own Hidden Admin settings, according to the existing Famora specification.

35. Google-inspired design system

Use the screenshot as inspiration:

Dark mode first-class
Rounded surfaces
Soft borders
Subtle elevation
Compact controls
Clear typography
Muted background
Strong current-date indicator
Minimal saturated colors
Familiar iconography
Smooth transitions

But don't copy Google's branding.

No:

Google logo
Google colors as primary branding
Google Calendar name

Use Famora's identity.

36. Data architecture

Before implementing UI, OpenCode should inspect the existing Prisma schema.

The conceptual model should support:

Family
 ├── Calendars
 │     ├── Events
 │     │     ├── Participants
 │     │     ├── Attachments
 │     │     ├── Reminders
 │     │     └── Recurrence
 │     │
 │     └── Permissions
 │
 └── Members

Potential models:

Calendar
CalendarMember / CalendarPermission
CalendarEvent
CalendarEventParticipant
CalendarEventReminder
CalendarEventAttachment
CalendarEventComment
CalendarEventRecurrence

Do not blindly create these models.

First inspect the existing Prisma schema for calendar/task models and extend the existing architecture rather than duplicating concepts.

37. Supabase Realtime

Before implementation, inspect Claude's current Supabase work.

Agenda should use a dedicated realtime channel, for example conceptually:

family:{familyId}:calendar

Subscribe to:

calendar_events
calendar_event_participants
tasks

where appropriate.

Every event must be scoped to the user's active family.

Do not weaken existing RLS to make realtime work.

38. Implementation phases

Do not attempt everything in one giant implementation.

Phase 1 — Foundation
Agenda route
Google-style layout
Toolbar
Mini-calendar
Day view
Calendar sidebar
Event grid
Phase 2 — Event CRUD
Create
Edit
Delete
All-day
Duration
Drag/drop
Resize
Colors
Phase 3 — Views
Week
Month
Agenda/Schedule
Year
Phase 4 — Collaboration
Participants
RSVP
Realtime
Event comments
Notifications
Phase 5 — Famora integration
Tasks
Files
Notebook
Family Chat
Birthdays
Family-specific features
Phase 6 — Mobile
Mobile Agenda
Mobile event creation
Touch interactions
Bottom navigation integration
39. Important UX principle

The Agenda should feel instant.

A family member should be able to:

Open Agenda
     ↓
Click 6 PM
     ↓
Type "Dinner"
     ↓
Press Enter
     ↓
DONE

No unnecessary wizard.

For advanced users:

Click "More options"
     ↓
Full event editor

This is one of the strongest interaction patterns worth taking from Google Calendar.

40. Definition of done

Do not consider Agenda complete merely because events can be displayed.

The first production-quality milestone should satisfy:

☐ Day view
☐ Week view
☐ Month view
☐ Agenda view
☐ Mini calendar
☐ Calendar visibility toggles
☐ Create event
☐ Quick event creation
☐ Full event editor
☐ Edit event
☐ Delete event
☐ All-day events
☐ Recurring events
☐ Event colors
☐ Drag events
☐ Resize events
☐ Family permissions
☐ RLS
☐ Realtime
☐ Optimistic updates
☐ Conflict handling
☐ Tasks integration
☐ Notifications
☐ RSVP
☐ Event attachments
☐ Event comments
☐ Search
☐ Mobile layout
☐ Accessibility
☐ Hidden Admin masking
☐ Unit tests
☐ Integration tests
☐ E2E calendar flow
☐ CI/build clean
Specific instruction to OpenCode

Before writing code, inspect the existing Famora Prisma schema, Supabase migrations, authorization kernel, Tasks implementation, global sidebar, and current realtime conventions. Reuse existing abstractions wherever possible. Do not introduce a parallel calendar architecture.