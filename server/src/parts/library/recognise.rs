//! Which track a file is, when its path is new or when it changed. Likes, playlists and plays hang on the answer:
//! **a wrong one is worse than none**, so in doubt it is a new track, and it is said.
//!
//! All the files of a scan are compared at once with all those that are gone, and what comes out is written in one
//! transaction: decided one after the other, a choice between two would look sure once the first is written.

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

use serde::Serialize;
use sqlx::{PgConnection, PgPool, Row};
use uuid::Uuid;

use super::folder::{Found, Stamp, from_bytes};
use super::problems::Reason;
use super::save::{hex, json};
use super::{sound, tags};

/// The most files gone that are said of a file that could be any of them.
const MOST_SAID: usize = 10;

/// The MusicBrainz ids of a recording, and of its place on a release.
#[derive(Debug, Clone, Copy, Default)]
pub struct Ids {
    pub recording: Option<Uuid>,
    pub release_track: Option<Uuid>,
}

impl Ids {
    /// Whether they have one in common. `None`: they have nothing to compare.
    fn agree(&self, other: &Ids) -> Option<bool> {
        let pairs = [
            self.recording.zip(other.recording),
            self.release_track.zip(other.release_track),
        ];
        let same = pairs.into_iter().flatten().map(|(one, other)| one == other);
        same.reduce(|one, other| one || other)
    }
}

/// A file of the folder that has to be recognised.
#[derive(Debug)]
pub struct Arrival {
    pub found: Found,
    /// The file known at this path, that has a track.
    pub here: Option<Uuid>,
    /// The one that has none: it could never be read.
    pub empty: Option<Uuid>,
    /// `None` until its tags are read.
    pub ids: Option<Ids>,
    /// `None` until its sound is, which is not always needed.
    pub hash: Option<Result<String, Reason>>,
    /// Whether it changed since the folder was listed. Its sound is then said `Refused`.
    pub changed: bool,
    /// Whether the last scan left it out as refused. Its sound is then read after all the others.
    pub late: bool,
}

impl Arrival {
    fn sound(&self) -> Option<&str> {
        self.hash.as_ref()?.as_deref().ok()
    }

    /// Whether its sound is not known today, and may be tomorrow.
    fn is_refused(&self) -> bool {
        matches!(self.hash, Some(Err(Reason::Refused)))
    }
}

/// A file with a track, that is gone, or whose path has a changed file.
#[derive(Debug)]
pub struct Candidate {
    pub id: Uuid,
    pub ids: Ids,
    pub hash: Option<String>,
    /// Whether the file at its path cannot be read for the moment. It is perhaps still this one.
    pub held: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Verdict {
    /// This candidate, by its place in the list.
    Is(usize),
    New,
    /// New, as it could be any of these.
    Undecided(Vec<usize>),
    /// Its sound would tell, and is refused today. Nothing is written of it: the next scan sees it again.
    Waits,
}

/// The verdict on each arrival. A candidate is given once at most.
pub fn recognise(arrivals: &[Arrival], candidates: &[Candidate]) -> Vec<Verdict> {
    let places = candidates.iter().enumerate();
    let places: HashMap<Uuid, usize> = places.map(|(at, it)| (it.id, at)).collect();
    let mut verdicts: Vec<Option<Verdict>> = vec![None; arrivals.len()];
    let mut free: Vec<bool> = candidates.iter().map(|it| !it.held).collect();
    let mut given = vec![false; candidates.len()];

    // At the same path, it is the same unless both its sound and its ids are others.
    let mut unsure = Vec::new();
    let mut waiting = Vec::new();
    let hashed = candidates.iter().filter(|it| it.hash.is_some()).count();
    for (at, arrival) in arrivals.iter().enumerate() {
        let here = arrival.here.and_then(|id| places.get(&id).copied());
        if arrival.changed {
            // Its ids may be those of what it was.
            verdicts[at] = Some(Verdict::Waits);
            if let Some(here) = here {
                free[here] = false;
                waiting.push(&candidates[here]);
            }
            continue;
        }
        let Some(here) = here else {
            continue;
        };
        let known = &candidates[here];
        let sound = known.hash.as_deref().zip(arrival.sound());
        let same_sound = sound.map(|(one, other)| one == other);
        let same_ids = known.ids.agree(&arrival.ids.unwrap_or_default());
        // Without ids that differ, only the sound of another file can say something.
        let itself = same_ids.is_none() && known.hash.is_some();
        if arrival.is_refused() && same_ids != Some(true) && hashed > usize::from(itself) {
            verdicts[at] = Some(Verdict::Waits);
            free[here] = false;
            waiting.push(known);
            continue;
        }
        match (same_sound, same_ids) {
            (_, Some(false)) if same_sound != Some(true) => {}
            // It may be one that is gone. If not, no id says that it is another.
            (Some(false) | None, None) if arrival.sound().is_some() => unsure.push((at, here)),
            _ => {
                verdicts[at] = Some(Verdict::Is(here));
                free[here] = false;
            }
        }
    }

    let mut is_unsure = vec![false; arrivals.len()];
    for (at, _) in &unsure {
        is_unsure[*at] = true;
    }

    // What could be a file whose path waits is not decided before it: that one may be somewhere else now.
    let held = candidates.iter().filter(|it| it.held).chain(waiting);
    let (mut held_ids, mut held_sounds) = (HashSet::new(), HashSet::new());
    for candidate in held {
        held_ids.extend(candidate.ids.release_track);
        held_sounds.extend(candidate.hash.as_deref());
    }
    for (at, arrival) in arrivals.iter().enumerate() {
        let id = arrival.ids.and_then(|ids| ids.release_track);
        let by_id = !is_unsure[at] && id.is_some_and(|id| held_ids.contains(&id));
        let by_sound = (arrival.sound()).is_some_and(|sound| held_sounds.contains(sound));
        if verdicts[at].is_none() && (by_id || by_sound) {
            verdicts[at] = Some(Verdict::Waits);
        }
    }

    let sounds_to_compare =
        (candidates.iter().zip(&free)).any(|(it, free)| *free && it.hash.is_some());

    // Elsewhere: both the same, else the same place on a release, else the same sound.
    for (by_id, by_sound) in [(true, true), (true, false), (false, true)] {
        let key = |ids: Ids, sound: Option<&str>| {
            let id = ids.release_track.filter(|_| by_id);
            let sound = sound.filter(|_| by_sound).map(str::to_owned);
            (id.is_some() == by_id && sound.is_some() == by_sound).then_some((id, sound))
        };
        let mut alike: HashMap<_, (Vec<usize>, Vec<usize>)> = HashMap::new();
        for (at, arrival) in arrivals.iter().enumerate() {
            // Only its sound takes a file away from a known path that no id contradicts.
            if verdicts[at].is_none()
                && (by_sound || !is_unsure[at])
                && let Some(key) = key(arrival.ids.unwrap_or_default(), arrival.sound())
            {
                alike.entry(key).or_default().0.push(at);
            }
        }
        for (at, candidate) in candidates.iter().enumerate() {
            if free[at]
                && let Some(key) = key(candidate.ids, candidate.hash.as_deref())
            {
                alike.entry(key).or_default().1.push(at);
            }
        }
        for (arrived, gone) in alike.into_values() {
            match (arrived.as_slice(), gone.as_slice()) {
                ([], _) | (_, []) => continue,
                ([one], [other]) => {
                    verdicts[*one] = Some(Verdict::Is(*other));
                    given[*other] = true;
                }
                _ => {
                    for at in &arrived {
                        verdicts[*at] = Some(if arrivals[*at].is_refused() && sounds_to_compare {
                            Verdict::Waits
                        } else {
                            Verdict::Undecided(gone.clone())
                        });
                    }
                }
            }
            for at in gone {
                free[at] = false;
            }
        }
    }

    // A known path is worth more than a choice between several.
    for (at, here) in unsure {
        if !matches!(verdicts[at], Some(Verdict::Is(_) | Verdict::Waits)) && !given[here] {
            verdicts[at] = Some(Verdict::Is(here));
        }
    }
    let verdicts = verdicts.into_iter().zip(arrivals);
    let verdicts = verdicts.map(|(verdict, arrival)| match verdict {
        Some(verdict) => verdict,
        None if arrival.is_refused() && sounds_to_compare => Verdict::Waits,
        None => Verdict::New,
    });
    verdicts.collect()
}

/// Those whose sound is needed: their ids say nothing sure, and there is a sound to compare with. And the late ones
/// at a known path: the sound of the others there is read with their tags.
pub fn to_hash(arrivals: &[Arrival], candidates: &[Candidate]) -> Vec<usize> {
    if candidates.iter().all(|it| it.hash.is_none()) {
        return Vec::new();
    }
    let verdicts = recognise(arrivals, candidates).into_iter().enumerate();
    verdicts
        .filter(|(at, verdict)| {
            let arrival = &arrivals[*at];
            let late = arrival.late && arrival.here.is_some();
            arrival.hash.is_none() && (late || !matches!(verdict, Verdict::Is(_) | Verdict::Waits))
        })
        .map(|(at, _)| at)
        .collect()
}

/// The files gone, those with these ids, and all those missing for longer but `back`.
pub async fn candidates(
    database: &PgPool,
    ids: &[Uuid],
    back: &[Uuid],
) -> Result<Vec<Candidate>, sqlx::Error> {
    let rows = sqlx::query(
        "select files.id, recording, release_track,
                case when hash_method = $3 then audio_hash end as audio_hash
         from files join tracks on tracks.file = files.id
         where files.id = any($1) or missing_since is not null and files.id <> all($2)",
    )
    .bind(ids)
    .bind(back)
    .bind(sound::METHOD)
    .fetch_all(database)
    .await?;
    let candidates = rows.into_iter().map(|row| {
        Ok(Candidate {
            id: row.try_get("id")?,
            ids: ids_of(&row)?,
            hash: row.try_get("audio_hash")?,
            held: false,
        })
    });
    candidates.collect()
}

fn ids_of(row: &sqlx::postgres::PgRow) -> Result<Ids, sqlx::Error> {
    Ok(Ids {
        recording: row.try_get("recording")?,
        release_track: row.try_get("release_track")?,
    })
}

/// Gives to the arrivals what a pass that was cut, or stopped by an alert, had read of them.
pub async fn recall(database: &PgPool, arrivals: &mut [Arrival]) -> Result<(), sqlx::Error> {
    let rows = sqlx::query(
        "select path, size, modified, recording, release_track, audio_hash,
                hash_problem, coalesce(hash_method = $2, false) as hashed
         from arrivals where method = $1",
    )
    .bind(tags::METHOD)
    .bind(sound::METHOD)
    .fetch_all(database)
    .await?;
    let mut read = HashMap::with_capacity(rows.len());
    for row in rows {
        let path: PathBuf = from_bytes(row.try_get("path")?);
        read.insert(path, row);
    }
    for arrival in arrivals {
        let Some(row) = read.get(&arrival.found.path) else {
            continue;
        };
        let stamp = Stamp {
            size: row.try_get("size")?,
            modified: row.try_get("modified")?,
        };
        if stamp != arrival.found.stamp {
            continue;
        }
        arrival.ids = Some(ids_of(row)?);
        if row.try_get("hashed")? {
            let problem: Option<&str> = row.try_get("hash_problem")?;
            arrival.hash = Some(match problem {
                Some(problem) => Err(Reason::named(problem)?),
                None => Ok(row.try_get("audio_hash")?),
            });
        }
    }
    Ok(())
}

/// What is written of a file that has to be recognised.
#[derive(Serialize)]
pub struct Kept {
    /// Of its row in `files`, when it goes there.
    id: Option<Uuid>,
    path: String,
    size: i64,
    modified: i64,
    recording: Option<Uuid>,
    release_track: Option<Uuid>,
    audio_hash: Option<String>,
    hash_method: Option<i32>,
    hash_problem: Option<&'static str>,
}

impl Kept {
    pub fn of(arrival: &Arrival) -> Kept {
        let ids = arrival.ids.unwrap_or_default();
        Kept {
            id: None,
            path: format!("\\x{}", hex(&arrival.found.path)),
            size: arrival.found.stamp.size,
            modified: arrival.found.stamp.modified,
            recording: ids.recording,
            release_track: ids.release_track,
            audio_hash: arrival.sound().map(str::to_owned),
            hash_method: arrival.hash.as_ref().map(|_| sound::METHOD),
            hash_problem: match &arrival.hash {
                Some(Err(reason)) => Some(reason.name()),
                _ => None,
            },
        }
    }
}

/// Keeps what a batch read of the arrivals, for a pass that begins again. What the system refused is not kept.
pub async fn keep(database: &PgPool, read: &[Kept]) -> Result<(), sqlx::Error> {
    sqlx::query(
        "insert into arrivals
         select path, size, modified, $2, recording, release_track, audio_hash,
                case when hash_problem = 'refused' then null else hash_method end, hash_problem
         from jsonb_to_recordset($1::jsonb) as new (
             path bytea, size bigint, modified bigint, recording uuid, release_track uuid, audio_hash text,
             hash_method integer, hash_problem text
         )
         on conflict (sha256(path)) do update set
             size = excluded.size, modified = excluded.modified, method = excluded.method,
             recording = excluded.recording, release_track = excluded.release_track,
             audio_hash = excluded.audio_hash, hash_method = excluded.hash_method,
             hash_problem = excluded.hash_problem",
    )
    .bind(json(&read)?)
    .bind(tags::METHOD)
    .execute(database)
    .await?;
    Ok(())
}

/// Writes the verdicts, all at once: which file is at which path. The tags are read after, by batches.
pub async fn settle(
    change: &mut PgConnection,
    arrivals: &[Arrival],
    candidates: &[Candidate],
    verdicts: &[Verdict],
) -> Result<(), sqlx::Error> {
    // Those that leave their path. The ones recognised get theirs just after.
    let mut away = Vec::new();
    let mut useless = Vec::new();
    let mut known = Vec::new();
    let mut new = Vec::new();
    let mut undecided: (Vec<Uuid>, Vec<Uuid>) = Default::default();
    for (arrival, verdict) in arrivals.iter().zip(verdicts) {
        if *verdict == Verdict::Waits {
            continue;
        }
        away.extend(arrival.here);
        let mut kept = Kept::of(arrival);
        if let Verdict::Is(at) = verdict {
            kept.id = Some(candidates[*at].id);
            away.extend(kept.id);
            useless.extend(arrival.empty);
            known.push(kept);
            continue;
        }
        let id = arrival.empty.unwrap_or_else(Uuid::now_v7);
        kept.id = Some(id);
        if let Verdict::Undecided(could_be) = verdict {
            for at in could_be.iter().take(MOST_SAID) {
                undecided.0.push(id);
                undecided.1.push(candidates[*at].id);
            }
        }
        if arrival.empty.is_some() {
            known.push(kept);
        } else {
            new.push(kept);
        }
    }

    // Nothing hangs on them: they never had a track.
    sqlx::query("delete from files where id = any($1)")
        .bind(useless)
        .execute(&mut *change)
        .await?;
    // First all of them, as two can exchange their paths.
    sqlx::query(
        "update files set replaced = true, missing_since = coalesce(missing_since, now()) where id = any($1)",
    )
    .bind(away)
    .execute(&mut *change)
    .await?;
    // `method = 0`: its tags are to read. A hash that was not needed is still good for a file that is as it was. Not
    // for one that changed and could not be read: its size and its date are the new ones, and its hash the old one.
    sqlx::query(
        "update files set
             path = new.path, size = new.size, modified = new.modified, method = 0, problem = null,
             missing_since = null, identified = true, replaced = false,
             audio_hash = case when new.hash_method is not null then new.audio_hash
                 when identified and (files.size, files.modified) = (new.size, new.modified) then files.audio_hash end,
             hash_method = case when new.hash_method is not null then new.hash_method
                 when identified and (files.size, files.modified) = (new.size, new.modified) then files.hash_method end,
             hash_problem = case when new.hash_method is not null then new.hash_problem
                 when identified and (files.size, files.modified) = (new.size, new.modified) then files.hash_problem end
         from jsonb_to_recordset($1::jsonb) as new (
             id uuid, path bytea, size bigint, modified bigint, audio_hash text, hash_method integer,
             hash_problem text
         )
         where files.id = new.id",
    )
    .bind(json(&known)?)
    .execute(&mut *change)
    .await?;
    sqlx::query(
        "insert into files (id, path, size, modified, method, identified, audio_hash, hash_method, hash_problem)
         select id, path, size, modified, 0, true, audio_hash, hash_method, hash_problem
         from jsonb_to_recordset($1::jsonb) as new (
             id uuid, path bytea, size bigint, modified bigint, audio_hash text, hash_method integer,
             hash_problem text
         )",
    )
    .bind(json(&new)?)
    .execute(&mut *change)
    .await?;
    // What is said of them now, in the place of what was before.
    let judged: Vec<Uuid> = known.iter().filter_map(|it| it.id).collect();
    sqlx::query("delete from undecided where file = any($1)")
        .bind(judged)
        .execute(&mut *change)
        .await?;
    sqlx::query("insert into undecided select * from unnest($1::uuid[], $2::uuid[])")
        .bind(undecided.0)
        .bind(undecided.1)
        .execute(&mut *change)
        .await?;
    sqlx::query("delete from arrivals")
        .execute(&mut *change)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The number of a MusicBrainz id, 0 for none.
    fn ids(recording: u128, release_track: u128) -> Ids {
        let id = |number| (number != 0).then(|| Uuid::from_u128(number));
        Ids {
            recording: id(recording),
            release_track: id(release_track),
        }
    }

    fn gone(id: u128, ids: Ids, hash: &str) -> Candidate {
        Candidate {
            id: Uuid::from_u128(id),
            ids,
            hash: (!hash.is_empty()).then(|| hash.to_owned()),
            held: false,
        }
    }

    /// `here`: the candidate known at its path, 0 for none.
    fn found(here: u128, ids: Ids, hash: &str) -> Arrival {
        Arrival {
            found: Found {
                path: PathBuf::new(),
                stamp: Stamp {
                    size: 0,
                    modified: 0,
                },
                lyrics: None,
                supported: true,
            },
            here: (here != 0).then(|| Uuid::from_u128(here)),
            empty: None,
            ids: Some(ids),
            hash: (!hash.is_empty()).then(|| Ok(hash.to_owned())),
            changed: false,
            late: false,
        }
    }

    /// The same, when its sound is refused.
    fn refused(here: u128, ids: Ids) -> Arrival {
        Arrival {
            hash: Some(Err(Reason::Refused)),
            ..found(here, ids, "")
        }
    }

    #[test]
    fn what_a_refused_sound_would_tell_waits_for_it() {
        let none = ids(0, 0);
        let candidates = [gone(1, ids(1, 1), "a"), gone(2, none, "b")];
        for (arrival, expected) in [
            // It could be the second, moved; or the same as before, with other ids.
            (refused(0, none), Verdict::Waits),
            (refused(1, none), Verdict::Waits),
            (refused(1, ids(2, 2)), Verdict::Waits),
            // An id is enough.
            (refused(1, ids(1, 1)), Verdict::Is(0)),
            (refused(0, ids(1, 1)), Verdict::Is(0)),
        ] {
            let said = format!("{arrival:?}");
            assert_eq!(recognise(&[arrival], &candidates), [expected], "{said}");
        }
        // It was written while it was read: not even its ids say something.
        let changed = Arrival {
            changed: true,
            ..refused(0, ids(1, 1))
        };
        assert_eq!(recognise(&[changed], &candidates), [Verdict::Waits]);
        // There is nothing to compare it with.
        let candidates = [gone(1, none, "a")];
        assert_eq!(
            recognise(&[refused(1, none)], &candidates),
            [Verdict::Is(0)]
        );
        assert_eq!(
            recognise(&[refused(0, none)], &[gone(1, none, "")]),
            [Verdict::New]
        );
        // What could be the one that waits does too, by its sound or by its id. The others do not.
        let candidates = [gone(1, ids(1, 1), "a"), gone(2, none, "b")];
        let arrivals = [
            refused(1, ids(2, 2)),
            found(0, none, "a"),
            found(0, none, "b"),
        ];
        assert_eq!(
            recognise(&arrivals, &candidates),
            [Verdict::Waits, Verdict::Waits, Verdict::Is(1)]
        );
        let mut held = gone(1, ids(1, 1), "a");
        held.held = true;
        let arrivals = [
            found(0, ids(3, 1), "c"),
            found(0, none, "a"),
            found(2, none, "a"),
            found(0, ids(1, 3), "c"),
        ];
        assert_eq!(
            recognise(&arrivals, &[held, gone(2, none, "b")]),
            [Verdict::Waits, Verdict::Waits, Verdict::Waits, Verdict::New]
        );
    }

    #[test]
    fn the_same_path_is_the_same_track_unless_both_differ() {
        let at_its_path = |before: (Ids, &str), after: (Ids, &str)| {
            let candidates = [gone(1, before.0, before.1)];
            recognise(&[found(1, after.0, after.1)], &candidates).remove(0)
        };
        let none = ids(0, 0);
        for (before, after, expected) in [
            // Retagged, or a better copy.
            ((ids(1, 1), "a"), (ids(2, 2), "a"), Verdict::Is(0)),
            ((ids(1, 1), "a"), (ids(1, 1), "b"), Verdict::Is(0)),
            ((ids(1, 1), "a"), (ids(1, 2), "b"), Verdict::Is(0)),
            ((ids(1, 1), "a"), (ids(2, 2), "b"), Verdict::New),
            // Nothing says that it is another.
            ((none, "a"), (none, "b"), Verdict::Is(0)),
            ((none, "a"), (ids(1, 1), "b"), Verdict::Is(0)),
            ((ids(1, 1), "a"), (none, "b"), Verdict::Is(0)),
            // Changed before its hash was computed.
            ((none, ""), (ids(1, 1), "b"), Verdict::Is(0)),
            ((ids(1, 1), ""), (ids(2, 2), "b"), Verdict::New),
        ] {
            assert_eq!(at_its_path(before, after), expected, "{before:?} {after:?}");
        }
    }

    #[test]
    fn the_place_on_a_release_goes_before_the_sound() {
        let none = ids(0, 0);
        let candidates = [gone(1, ids(1, 1), "a"), gone(2, none, "b")];
        let arrivals = [found(0, ids(1, 1), "b"), found(0, none, "a")];
        assert_eq!(
            recognise(&arrivals, &candidates),
            [Verdict::Is(0), Verdict::New]
        );
        // The recording alone is on the album and on the best-of.
        assert_eq!(
            recognise(&[found(0, ids(1, 2), "c")], &candidates),
            [Verdict::New]
        );
        // Two copies of a release, that moved together.
        let candidates = [gone(1, ids(1, 1), "a"), gone(2, ids(1, 1), "b")];
        let arrivals = [found(0, ids(1, 1), "b"), found(0, ids(1, 1), "a")];
        assert_eq!(
            recognise(&arrivals, &candidates),
            [Verdict::Is(1), Verdict::Is(0)]
        );
    }

    #[test]
    fn nothing_is_chosen_between_two() {
        let none = ids(0, 0);
        let candidates = [gone(1, none, "a"), gone(2, none, "a"), gone(3, none, "b")];
        let arrivals = [found(0, none, "a"), found(0, none, "b")];
        assert_eq!(
            recognise(&arrivals, &candidates),
            [Verdict::Undecided(vec![0, 1]), Verdict::Is(2)]
        );
        let arrivals = [found(0, none, "b"), found(0, none, "b")];
        let either = Verdict::Undecided(vec![2]);
        assert_eq!(recognise(&arrivals, &candidates), [either.clone(), either]);
        // Its id could be either, and its sound does not say which.
        let candidates = [gone(1, ids(1, 1), "a"), gone(2, ids(1, 1), "b")];
        assert_eq!(
            recognise(&[found(0, ids(1, 1), "c")], &candidates),
            [Verdict::Undecided(vec![0, 1])]
        );
    }

    #[test]
    fn a_known_path_can_hold_another_file_that_moved() {
        let none = ids(0, 0);
        let candidates = [gone(1, none, "a"), gone(2, none, "b")];
        // They exchanged their names.
        let arrivals = [found(1, none, "b"), found(2, none, "a")];
        assert_eq!(
            recognise(&arrivals, &candidates),
            [Verdict::Is(1), Verdict::Is(0)]
        );
        // The first moved, and something else has its name.
        let arrivals = [found(1, none, "c"), found(0, none, "a")];
        assert_eq!(
            recognise(&arrivals, &candidates),
            [Verdict::New, Verdict::Is(0)]
        );
    }

    #[test]
    fn an_id_alone_takes_nothing_away_from_a_known_path() {
        let none = ids(0, 0);
        let candidates = [gone(1, ids(1, 1), "a"), gone(2, none, "b")];
        let arrivals = [found(1, none, "c"), found(2, ids(1, 1), "d")];
        assert_eq!(
            recognise(&arrivals, &candidates),
            [Verdict::Is(0), Verdict::Is(1)]
        );
        // Its sound does, even when the one that was there was never hashed.
        let candidates = [gone(1, none, "a"), gone(2, none, "")];
        assert_eq!(
            recognise(&[found(2, none, "a")], &candidates),
            [Verdict::Is(0)]
        );
    }

    #[test]
    fn a_known_path_is_worth_more_than_a_choice_between_several() {
        let none = ids(0, 0);
        let candidates = [gone(1, none, "a"), gone(2, none, "b"), gone(3, none, "b")];
        assert_eq!(
            recognise(&[found(1, none, "b")], &candidates),
            [Verdict::Is(0)]
        );
        // Two copies of what was there: neither is the one that moved.
        let arrivals = [
            found(1, none, "c"),
            found(0, none, "a"),
            found(0, none, "a"),
        ];
        let either = Verdict::Undecided(vec![0]);
        assert_eq!(
            recognise(&arrivals, &candidates),
            [Verdict::Is(0), either.clone(), either]
        );
    }

    #[test]
    fn a_sound_is_read_only_when_the_ids_do_not_say() {
        let none = ids(0, 0);
        let candidates = [gone(1, ids(1, 1), "a"), gone(2, none, "b")];
        let arrivals = [found(0, ids(1, 1), ""), found(0, none, "")];
        assert_eq!(to_hash(&arrivals, &candidates), [1]);
        assert!(to_hash(&arrivals, &[gone(1, none, "")]).is_empty());
        // Its ids would be enough, but its sound was not read with its tags.
        let mut late = found(1, ids(1, 1), "");
        late.late = true;
        assert_eq!(to_hash(&[late], &candidates), [0]);
    }
}
