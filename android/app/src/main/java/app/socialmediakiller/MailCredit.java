package app.socialmediakiller;

import java.util.ArrayList;
import java.util.List;

/**
 * The rule for the time that tidying mails pays back: 20 seconds per mail,
 * paid as whole minutes, never more than ten minutes a day, and no mail pays
 * twice.
 *
 * Only a mail that leaves the inbox counts as done: trash or archive.
 * "Keep" changes nothing, so it pays nothing and is not remembered either,
 * which means a kept mail can still pay later.
 *
 * Plain Java, no Android code, so a JVM test can check it.
 */
public final class MailCredit {

    /** The mail goes to the trash. Never final. */
    public static final String TRASH = "trash";
    /** The mail leaves the inbox but stays in the account. */
    public static final String ARCHIVE = "archive";
    /** The mail stays where it is, so nothing is done. */
    public static final String KEEP = "keep";

    /** One finished mail pays this many seconds. */
    public static final int SECONDS_PER_MAIL = 20;
    /** The mail way never pays more than this per day. */
    public static final int MAX_MINUTES_PER_DAY = 10;
    /** Older ids fall out of the list, so a very old mail may pay again. */
    public static final int MAX_REMEMBERED = 100;

    private MailCredit() {
    }

    /** One mail the user handled, and what they did with it. */
    public static final class Handled {
        public final String id;
        public final String action;

        public Handled(String id, String action) {
            this.id = id == null ? "" : id;
            this.action = action == null ? "" : action;
        }
    }

    /** Only trash and archive finish a mail. Keep does not. */
    public static boolean pays(String action) {
        return TRASH.equals(action) || ARCHIVE.equals(action);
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
     * @param finished       mails handled in this run, with their action, in order
     * @param doneToday      ids that already paid today
     * @param alreadyMinutes minutes already paid for mails today
     */
    public static Result plan(List<Handled> finished, List<String> doneToday, int alreadyMinutes) {
        List<String> ids = new ArrayList<>();
        if (doneToday != null) {
            for (String id : doneToday) addOnce(ids, id);
        }
        int counted = 0;
        if (finished != null) {
            for (Handled mail : finished) {
                if (mail == null || !pays(mail.action)) continue;
                if (mail.id.isEmpty() || ids.contains(mail.id)) continue;
                ids.add(mail.id);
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
