# Monittor

An attendance tracker for university students. The language below names what users record and the changes they can reverse.

## Language

**Activity**:
A recorded, reversible change to a user's **Semester**, **Course**, **Schedule** or **Attendance** state. An Activity can be applied in an undo or a redo direction.
_Avoid_: event, action, command, history item

**Semester**:
A term of study that owns a set of **Course**s and defines the period in which **Attendance** counts.
_Avoid_: term

**Active Semester**:
The **Semester** a user is currently working in; if it disappears, a remaining **Semester** takes its place.
_Avoid_: current term, selected semester

**Course**:
A subject within a **Semester**, carrying the threshold that decides when **Attendance** is sufficient.
_Avoid_: subject

**Schedule**:
A recurring class slot of a **Course** at which **Attendance** is marked.
_Avoid_: timetable entry, slot

**Attendance**:
The record of whether a student attended a **Schedule** on a given date.
_Avoid_: attendance row

**Dashboard**:
The derived view of a user's **Attendance** for a given week.
_Avoid_: home screen, overview

**Preferences**:
A user's saved choices for how the **Dashboard** looks and behaves.
_Avoid_: settings, options, configuration

**Forecast**:
A projection of a **Course**'s **Attendance** into future classes.
_Avoid_: prediction, estimate

**Shared Semester**:
A **Semester** enabled for collaboration via a share code. An **Owner** manages membership, deletion, and delegated admins; an **Admin** can edit shared **Course** definitions, **Schedule**s, and **Shared Cancellation**s for assigned **Course**s; a **Member** tracks personal **Attendance** and notes within it.
_Avoid_: group term, collaborative semester

**Shared Cancellation**:
A **Semester**-level cancellation of a **Schedule** on a date inside a **Shared Semester**. Members cannot override or clear it; an **Owner** or assigned **Admin** can create, clear, or replace it.
_Avoid_: global cancel, locked cancellation

**Course Override**:
A user's personal display and calculation overrides (name, color, icon, threshold, OD rule, hidden state) layered over a **Course**'s shared base values without modifying the shared **Course**.
_Avoid_: course pref, personal alias

**Class Note**:
A user's private text note attached to a specific **Schedule** and date.
_Avoid_: slot note, lecture memo

**Day Note**:
A user's private text note attached to a specific **Semester** and date.
_Avoid_: date note, daily memo

**Holiday**:
A bulk cancellation across scheduled classes over a date range, recorded as **Shared Cancellation**s in a **Shared Semester** or personal cancelled **Attendance** otherwise.
_Avoid_: break range, bulk cancel

**Compensation Schedule**:
An `AD_HOC` one-off **Schedule** created for a specific date (directly or by rescheduling a cancelled class) inside its **Semester** date range.
_Avoid_: extra slot, makeup class

**Ownership Transfer**:
Reassigning a **Shared Semester**'s **Owner** role to an existing member before the departing **Owner** leaves or deletes their account.
_Avoid_: handoff, owner swap

**Location Zone**:
A named campus or classroom boundary (either a locked NITT preset or a user-defined circle or polygon) linked to one or more **Course**s. Static zone coordinates sync per account; live device checks never leave the phone.
_Avoid_: geofence pin, classroom spot

**Auto-Attendance**:
The optional Android background workflow that derives a 7-day plan of unmarked **Schedule** windows, checks whether the device visits a linked **Location Zone** strictly on-device during class, and records **Attendance** only if still unmarked.
_Avoid_: background tracker, GPS logger
