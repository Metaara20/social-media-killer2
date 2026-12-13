package app.socialmediakiller;

import java.util.ArrayList;
import java.util.List;

/**
 * The rule for the time that tidying mails pays back: 20 seconds per mail,
 * paid as whole minutes, never more than ten minutes a day, and no mail pays
 * twice. Plain Java, no Android code, so a JVM test can check it.
 */
public final class MailCredit {

    /** One finished mail pays this many seconds. */
    public static final int SECONDS_PER_MAIL = 20;
    /** The mail way never pays more than this per day. */
    public static final int MAX_MINUTES_PER_DAY = 10;
    /** Older ids fall out of the list, so a very old mail may pay again. */
    public static final int MAX_REMEMBERED = 100;

    private MailCredit() {
    }

    /** What the finished mails pay, and which ids to keep for today. */
    public static final class Result {
        /** Whole minutes to credit now, already capped. */
        public final int minutes;
        /** Finished mails that were not counted before. */
        public final int countedMails;
        /** Mails that paid today, newest last, at most {@link #MAX_REMEMBERED}. */
        public final List<String> doneIds;

        Result(int minutes, int countedMails, List<String> doneIds) {
            this.minutes = minutes;
            this.countedMails = countedMails;
            this.doneIds = doneIds;
        }
    }

    /**
     * @param finished       ids of the mails handled in this run, in order
     * @param doneToday      ids that already paid today
     * @param alreadyMinutes minutes already paid for mails today
     */
    public static Result plan(List<String> finished, List<String> doneToday, int alreadyMinutes) {
        List<String> ids = new ArrayList<>();
        if (doneToday != null) {
            for (String id : doneToday) addOnce(ids, id);
        }
        int counted = 0;
        if (finished != null) {
            for (String id : finished) {
                if (id == null || id.isEmpty() || ids.contains(id)) continue;
                ids.add(id);
                counted++;
            }
        }
        while (ids.size() > MAX_REMEMBERED) ids.remove(0);

        int minutes = (counted * SECONDS_PER_MAIL) / 60;
        int already = Math.max(0, alreadyMinutes);
        int give = Math.max(0, Math.min(minutes, MAX_MINUTES_PER_DAY - already));
        return new Result(give, counted, ids);
    }

    private static void addOnce(List<String> ids, String id) {
        if (id == null || id.isEmpty() || ids.contains(id)) return;
        ids.add(id);
    }
}
