package app.socialmediakiller;

/**
 * The rule for the series ("X Tage unter Limit").
 *
 * A day counts when the watched apps stayed inside what the day allowed.
 * Using the limit up exactly still counts, which the old `left > 0` did not.
 * Borrowed minutes are not earned, so a day that needed them does not count.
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

        Result(int count, int best) {
            this.count = count;
            this.best = best;
        }
    }

    /**
     * Midnight: a day under the limit adds one day, a day over it starts again
     * at zero. The best series keeps the highest value it ever had.
     */
    public static Result nextDay(boolean underYesterday, int count, int best) {
        int streak = underYesterday ? Math.max(0, count) + 1 : 0;
        return new Result(streak, Math.max(Math.max(0, best), streak));
    }
}
