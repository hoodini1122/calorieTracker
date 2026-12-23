# NutriTrack privacy policy: health data

_Last updated: [RELEASE DATE]_

This policy explains what NutriTrack does with the health and fitness data you allow it to read from Health Connect on your Android phone: what it reads, where that data goes, how long it is kept, and how you delete it. If anything here is unclear, contact us (see [Contact](#contact)).

## The short version

- NutriTrack reads health data from Health Connect only for the types you allow, and only while you have the app open.
- That data is sent to NutriTrack's own servers so the app can show it on your dashboard. We do not sell it, show you ads based on it, or share it with anyone else.
- NutriTrack never writes anything into Health Connect.
- Raw heart-rate readings are deleted after 90 days. Daily summaries are kept until you erase your health data or delete your account.
- You can erase your health data on our servers at any time from **Settings → Health → Erase my health data**, or delete your whole account from **Settings → Account → Delete account**.

## What we read from Health Connect

When you connect Health Connect, Android asks you to allow each of the following. You can allow some and refuse others, and you can change your choices at any time in Health Connect's settings. NutriTrack reads only the types you allowed.

| Type | What we keep |
| --- | --- |
| Steps | Step counts and the time span each count covers |
| Distance | Distance and its time span |
| Active calories burned | Calories and their time span |
| Exercise | Each session's type, start and end time, and title (if the recording app gave it one) |
| Sleep | Each session's start and end time, title (if any), and sleep stages (awake, light, deep, REM) |
| Heart rate | Individual heart-rate readings with their times |
| Resting heart rate | Each reading and its time |
| Heart rate variability (RMSSD) | Each reading and its time |
| Oxygen saturation (SpO2) | Each reading and its time |
| Respiratory rate | Each reading and its time |
| Blood pressure | Systolic and diastolic values, body position and measurement location, and time |
| Body temperature | Each reading, measurement location and time |

Heart-rate recordings are stored in full in normal use. A single, very long recording with more than about 20,000 readings is thinned before upload to keep it within our limits. The app keeps evenly spaced readings plus the first, last, lowest and highest ones, and it never averages or invents values.

For every record we also keep:

- Health Connect's ID for the record, so the same record is never stored twice.
- The name of the app that recorded it (for example, your watch's companion app).
- When that app last changed it.
- The time zone offset at the time.

For steps, distance, active calories and sleep, your phone also sends **one total per day**. These are the same deduplicated totals Health Connect itself shows, so a phone and a watch that both count your steps are not added together.

We do not read any Health Connect type that is not in this list, including weight, nutrition and exercise routes. We do not read your location.

### When data is read

NutriTrack reads Health Connect **only while the app is open on your screen**. It cannot read Health Connect while it is closed, so if a number on your dashboard has not updated, open the app and it will sync. If you do not open the app, nothing is sent, and the dashboard shows data only up to your last visit.

The first time you connect, NutriTrack can read up to the **last 30 days** of data that already exists in Health Connect. It cannot read anything older.

## Workouts you log in NutriTrack

When you use the Training tab, NutriTrack stores what you enter: your workout plans, and for each workout its name, date, start and finish time, exercises, weights, repetitions and the time you completed each set. This data comes from you, not from Health Connect. It is stored on our servers, linked to your NutriTrack account, and is never written to Health Connect.

While a workout is in progress, a copy is also kept on your phone so that nothing is lost without a connection. It is removed when you finish or discard the workout, and when you delete your account.

We use this data only to show you your plans, workouts, progress and personal bests. The limits in [How we use it, and how we don't](#how-we-use-it-and-how-we-dont) apply to it as well.

## Where your health data goes

- **To NutriTrack's servers.** The data is sent over an encrypted (HTTPS) connection to NutriTrack's health service and stored in its database. It is linked to your NutriTrack account.
- **On your phone, in the app's own storage.** While a sync is in progress, the data waiting to be uploaded is kept there and removed once our servers have accepted it. The app also keeps some bookkeeping, which contains no health values:
  - a list of the records it has uploaded whose own start time is within the last 30 days: the ID, start time and last-changed time of each (records that started earlier are dropped from the list);
  - the time of each data type's last successful sync;
  - Health Connect's change markers, which tell the app where it stopped reading;
  - removals waiting to be sent to our servers: the ID and last-changed time of each record. Each entry is kept until our servers accept the removal, or until there is nothing left to remove because the record was uploaded again or deleted in a later sync. Erasing clears this queue;
  - the time of your last erase;
  - only while the app is reading Health Connect again from scratch (see [How long we keep it](#how-long-we-keep-it)), the IDs of the records Health Connect returned. They are cleared when that read finishes.
- **Nowhere else.** NutriTrack does not write anything back into Health Connect. It does not send your health data to any other company, apart from the hosting provider that runs our servers and database on our behalf. That provider stores the data so the service can run. We do not give it, or anyone else, your health data for any other purpose.

## How we use it, and how we don't

We use your health data **only** to show it back to you in NutriTrack: your daily activity, sleep, heart rate and other vitals, their trends over time, and a stress estimate we calculate from your heart rate variability and heart rate.

We do **not**:

- sell your health data, or any data derived from it;
- use it for advertising, or share it with advertisers or ad networks;
- share it with data brokers or any other third party;
- use it to decide on credit, lending, insurance or employment, or let anyone else do so;
- use it to train machine-learning or AI models.

## How long we keep it

| Data | How long |
| --- | --- |
| Raw heart-rate readings (each individual reading and the record it belongs to) | **90 days** from the time of the reading, then deleted automatically. A cleanup job runs once a day. |
| Daily summaries (for each day and metric: the total, minimum, maximum and number of readings) | Until you erase your health data or delete your account. Older days keep their summary after the raw heart-rate readings behind them are deleted. |
| Daily totals sent by your phone (steps, distance, active calories, sleep) | Until you erase your health data or delete your account. |
| All other records (steps, distance, calories, exercise, sleep and its stages, resting heart rate, HRV, SpO2, respiratory rate, blood pressure, body temperature) | Until you erase your health data or delete your account. |
| Workout plans and workouts you log in NutriTrack | Until you delete your account. If you discard a workout, its exercises and sets are deleted; its name, date and times stay until you delete your account. |

When you delete or change a record in Health Connect, Health Connect tells the app, and NutriTrack applies that change to its copy directly the next time you open the app and it syncs.

If the app has not been opened for a long time, Health Connect may stop reporting individual changes. The app then reads the last 30 days again from scratch. It compares what Health Connect returns with its list of records it uploaded earlier (see [Where your health data goes](#where-your-health-data-goes)). It asks our servers to remove those that Health Connect no longer has, and only if our copy has not changed since this phone uploaded it.

This has limits:

- **Daily totals** for steps, distance, active calories and sleep are read again for the last 30 days on every sync, so a change inside those 30 days is corrected. **Totals for days older than 30 days are not corrected**, even if you delete activity from those days.
- **Some deletions are never detected.** When Health Connect could not report changes, the app can detect a deletion only for records that started in the last 30 days. Older records deleted during that gap stay in our copy, because the app never learns they were deleted.
- **Detected removals can take many opens.** Removals the app has detected are sent the next time you open the app and it syncs. Each sync sends only a limited number, so a very large batch of removals may take many opens to clear.

To be sure data is gone from our servers, use [Erase](#erasing-your-health-data).

## Erasing your health data

**Settings → Health → Erase my health data** deletes, on our servers:

- every health record,
- every heart-rate reading and sleep stage,
- every daily summary and daily total,
- the sync status we hold for your account.

What you should know before you press it:

- **It cannot be undone.** We cannot recover erased data.
- **It does not erase workouts you logged in NutriTrack.** Your workout plans and logged workouts stay until you delete your account.
- **It does not touch Health Connect.** Your data in Health Connect on your phone, and in the apps that recorded it, stays exactly as it was. To delete it there, use Health Connect or those apps.
- **Erased data is not imported again from this phone.** After an erase, this phone sends only data from the erase onward, even when it has to read Health Connect again from scratch. Daily totals are not sent for any day up to and including the day you erased. After erasing, the dashboard stays empty until new Health Connect data arrives.
- **Reinstalling the app or using another phone is different.** Our servers keep no record of what you erased, and the record on your phone is lost when you reinstall or switch phones. So the app can import up to the last 30 days of Health Connect data again. To prevent that, remove NutriTrack's Health Connect permissions (below) before you reinstall or sign in on another phone, or delete the data in Health Connect itself.

### Stopping data collection

To stop NutriTrack from reading Health Connect, remove its permissions in **Health Connect → App permissions → NutriTrack**. Nothing more is read or sent after that. Data already on our servers stays until you erase it or delete your account.

## Deleting your account

**Settings → Account → Delete account** deletes your whole NutriTrack account. You confirm it by typing DELETE, so it cannot happen with a stray tap.

This deletes from our servers:

- your profile: your name, email address, Google account ID, photo link, and the body details and objective you entered;
- your nutrition goals and weight log;
- your food diary and water log;
- your workout plans and logged workouts;
- feedback you sent us;
- foods you submitted to the shared food catalogue that are still waiting for review or were not accepted;
- all of your health data, as described in [Erasing your health data](#erasing-your-health-data).

What you should know before you press it:

- **It cannot be undone.** We cannot recover a deleted account or its data.
- **Sign-in stops working at once.** You are signed out on this phone, and the account cannot be signed in to again from any device.
- **Deletion finishes on its own.** Our servers remove the data from each of our services in turn, usually within minutes. If one of them is unavailable, we keep retrying until it succeeds. Signing in never works while that happens. A sign-in that was already active when you pressed delete, for example on another device, can still add diary entries, food submissions, workouts or health data until it expires, which takes at most the configured access-token lifetime (currently 15 minutes). The deletion waits out that period and then removes that data too, before it removes your account record. If signing in still tells you the account is being deleted a day later, email us at the address in [Contact](#contact) and we will complete the deletion.
- **Some things remain:**
  - Foods you submitted that we published to the shared food catalogue stay there, without any link to you.
  - We keep a record of the deletion itself, indefinitely after your account is deleted. It holds your former account ID, when deletion was requested, when each of our services finished, the earliest time the final clean-up pass could run, when the deletion completed, the number of attempts, when the next attempt was due, and the most recent failure reason if there was one (a sanitised description of what failed and, where there is one, an HTTP status code, without any response contents or personal details). It holds no name, email address, profile, diary, workout or health data.
  - Copies of deleted data may remain in our database backups and server logs until those backups and logs expire.
- **Health Connect on your phone is not changed.** Your data in Health Connect, and in the apps that recorded it, stays exactly as it was. To delete it there, use Health Connect or those apps. On this phone, NutriTrack then tries to remove its own Health Connect permissions and everything it stored for your account. If the app is closed or stops at the wrong moment, that clean-up may not run. You can always finish it yourself: clear NutriTrack's storage in Android's app settings, and remove NutriTrack's permissions in Health Connect's settings. Android may only show the permissions as removed after the app restarts.
- **Signing up again starts from nothing.** If you later sign in with the same Google account, you get a new, empty account. Once NutriTrack's Health Connect permissions have been removed, nothing is read until you allow it again, and then the app can import up to the last 30 days. If they were not removed (see above), the new account can start importing up to the last 30 days when you next open the app.

## Security and who can see your data

- Your health data is stored against your NutriTrack account. Every request for it must carry your sign-in token, and our servers return only the data belonging to the account that token identifies.
- Data travels between the app and our servers over HTTPS.
- Access to the servers and database is limited to what running and supporting the service requires. We do not use your health data for anything other than showing it to you in NutriTrack.

What we do **not** claim:

- Your health data is **not end-to-end encrypted**. Our servers can read it, because they have to in order to build your dashboard.
- We do not offer a separate passcode or lock for the health section of the app. Anyone who can use your signed-in NutriTrack app can see your health data in it.

## Your rights and how to contact us

You can ask us at any time to:

- **send you a copy** of the health data we hold for your account;
- **delete** it (you can also do this yourself, see [Erasing your health data](#erasing-your-health-data) and [Deleting your account](#deleting-your-account));
- **correct** it. In practice the data comes from Health Connect, so the fastest fix is to correct it in Health Connect or the app that recorded it. NutriTrack picks up the change on the next sync.

Today the app has no button to download your data. To get a copy, email us at the address below. To delete your whole account, use **Settings → Account → Delete account** (see [Deleting your account](#deleting-your-account)).

### Contact

[OPERATOR NAME]
[CONTACT EMAIL]
[POSTAL ADDRESS, if required in your jurisdiction]

We answer requests within [30] days.

## Changes to this policy

If we change how we handle health data, we will update this page and the date at the top.
