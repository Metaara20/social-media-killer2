package app.socialmediakiller;

/**
 * The rule for the series ("X Tage unter Limit").
 *
 * A day counts when the watched apps stayed inside what the day allowed.
 * Using the limit up exactly still counts, which the old `left > 0` did not.
 * Borrowed minutes are not earned, so a day that needed them does not count.
 *
 * Joker: with the setting on, the first missed day of a Monday-based week
 * keeps the series alive. The joker day does not add a day, and a second
 * missed day in the same week ends the series. A new week resets the joker.
 *
 * Plain Java, no Android code, so a JVM test can check it.
 */
public final class StreakRule {

    private StreakRule() {
    }

    /**
     * Was the day inside its own limit?
     *
     * @param used     minutes the watched apps were used
     * @param allowed  minutes the day allowed (limit, earned, carry, credit,
     *                 and the borrowed minutes)
     * @param borrowed part of {@code allowed} that was borrowed
     */
    public static boolean underLimit(int used, int allowed, int borrowed) {
        int own = Math.max(0, allowed) - Math.max(0, borrowed);
        if (own < 0) own = 0;
        return Math.max(0, used) <= own;
    }

    /** What a new day does to the series. */
    public static final class Result {
        /** Days in a row, including the new day when it counts. */
        public final int count;
        /** Best series ever, never below {@link #count}. */
        public final int best;
        /** Week whose joker was spent by this missed day; the old one when none. */
        public final String jokerWeek;

        Result(int count, int best, String jokerWeek) {
            this.count = count;
            this.best = best;
            this.jokerWeek = jokerWeek == null ? "" : jokerWeek;
        }
    }

    /** Midnight without a joker setting: a good day adds one, a bad day starts at zero. */
    public static Result nextDay(boolean underYesterday, int count, int best) {
        return nextDay(underYesterday, count, best, false, "", "");
    }

    /**
     * Midnight with the joker rule.
     *
     * @param underYesterday was yesterday at or under its own limit?
     * @param missedWeek     Monday of yesterday's week (yyyy-mm-dd)
     * @param usedJokerWeek  week whose joker is already spent ("" when none)
     */
    public static Result nextDay(boolean underYesterday, int count, int best,
                                 boolean jokerEnabled, String missedWeek, String usedJokerWeek) {
        int safeCount = Math.max(0, count);
        int safeBest = Math.max(0, best);
        String spent = usedJokerWeek == null ? "" : usedJokerWeek;
        if (underYesterday) {
            int streak = safeCount + 1;
            return new Result(streak, Math.max(safeBest, streak), spent);
        }
        if (jokerAvailable(jokerEnabled, missedWeek, spent)) {
            // The joker keeps the series alive but does not add a day.
            return new Result(safeCount, safeBest, missedWeek);
        }
        return new Result(0, safeBest, spent);
    }

    /** Is this week's joker still free for a missed day? */
    public static boolean jokerAvailable(boolean enabled, String missedWeek, String usedJokerWeek) {
        if (!enabled) return false;
        if (missedWeek == null || missedWeek.isEmpty()) return false;
        return !missedWeek.equals(usedJokerWeek == null ? "" : usedJokerWeek);
    }
}
