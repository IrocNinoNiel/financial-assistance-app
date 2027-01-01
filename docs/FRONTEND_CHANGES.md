# Frontend changes needed for the QA fixes

Deploy these with the backend. Items 1 and 2 stop working without them. Refusals still use status 400 with "Access denied".

## Must change

1. **Opening student documents.** `/uploads/docs/{filename}` is now refused. Every document in the API has a new `fileUrl`. Open `${API_URL}${fileUrl}` as it is. The link works for 8 hours, so load the list again instead of storing it.
   Screens: `ApplicationList`, `FinasProperList`, `PoolingList`, `RankingList`, `StudentRequirements`.
2. **Changing a password.** `PUT /auth/change-password` also needs `currentPassword`. Every session ends after the change, this one included, so send the user to sign in again.

## Should change

3. **Too many sign-in attempts.** `POST /auth/login` answers 429 after 10 wrong passwords for one account in 15 minutes, and `POST /auth/forgot-password` after 5 requests. Show the message in `errorDetails`.
4. **Ranking screen.** Applicants left out of a ranking are in `excluded`, each with a `reasons` list.
5. **Ended sessions.** A deleted user, or one whose password changed, gets "Invalid API Token". Send them to sign in.

## Who can do what

| Action | Allowed |
|---|---|
| Create, delete or change the role of a user | System admin |
| List users, students | System admin, coordinator |
| Open or edit a user account | The user; admins. Coordinators can open only |
| Add, edit, delete schools and academic years | System admin |
| Open or edit a student profile and documents | That student, coordinators, admins |
| Open, edit, rank or award a scholarship | Its coordinator, admins |

## Input rules

- Mobile numbers at registration: 11 digits starting with 09.
- Names and scholarship names cannot be blank. Passwords cannot be only spaces.
- Allowance per student cannot be more than the fund allocation.
- Uploaded files must really be the type their name says.

## Optional

`GET /users` accepts `limit` and `offset`, and returns `total`. Without them it returns every user, as before.
