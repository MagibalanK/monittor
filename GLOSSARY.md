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
