package app.socialmediakiller;

import java.util.ArrayList;
import java.util.List;

/**
 * The Daily Plan credit rule at the lock screen: one confirmed Notion task
 * pays the bonus (default 3 minutes), at most the daily cap (default 15),
 * and the same task pays only once per day. Only an id that Notion confirmed
 * is passed in here.
 */
public final class PlanCredit {

    public static final int BONUS_DEFAULT = 3;
    public static final int MAX_MINUTES_PER_DAY_DEFAULT = 15;
    /** Older ids fall out of the list, so a task from long ago may pay again. */
    public static final int MAX_REMEMBERED = 100;

    private PlanCredit() {
    }

    public static final class Result {
        /** Whole minutes to credit now, already capped. */
        public final int minutes;
        /** Tasks that paid today, at most {@link #MAX_REMEMBERED}. */
        public final List<String> paidIds;

        Result(int minutes, List<String> paidIds) {
            this.minutes = minutes;
            this.paidIds = paidIds;
        }
    }

    /**
     * @param itemId         the task that Notion just confirmed as done
     * @param paidToday      ids that already paid today
     * @param alreadyMinutes minutes already paid for plan tasks today
     * @param bonus          minutes one task pays
     * @param maxPerDay      daily cap for plan-task minutes
     */
    public static Result plan(String itemId, List<String> paidToday, int alreadyMinutes, int bonus, int maxPerDay) {
        List<String> ids = new ArrayList<>();
        if (paidToday != null) {
            for (String id : paidToday) addOnce(ids, id);
        }
        String id = itemId == null ? "" : itemId.trim();
        int give = 0;
        if (!id.isEmpty() && !ids.contains(id)) {
            ids.add(id);
            int b = Math.max(0, Math.min(30, bonus));
            int cap = Math.max(0, maxPerDay);
            int already = Math.max(0, alreadyMinutes);
            give = Math.max(0, Math.min(b, cap - already));
        }
        while (ids.size() > MAX_REMEMBERED) ids.remove(0);
        return new Result(give, ids);
    }

    private static void addOnce(List<String> ids, String id) {
        if (id == null || id.isEmpty() || ids.contains(id)) return;
        ids.add(id);
    }
}
