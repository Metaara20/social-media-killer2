package app.socialmediakiller;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.junit.Test;

/**
 * The mail credit rule: 20 s per mail, whole minutes, ten a day, none twice.
 * Only trash and archive count; keep does nothing.
 */
public class MailCreditTest {

    private static List<String> ids(String... values) {
        return new ArrayList<>(Arrays.asList(values));
    }

    /** Mails that were trashed, which is a finished mail. */
    private static List<MailCredit.Handled> trashed(String... values) {
        return handled(MailCredit.TRASH, values);
    }

    private static List<MailCredit.Handled> handled(String action, String... values) {
        List<MailCredit.Handled> mails = new ArrayList<>();
        for (String id : values) mails.add(new MailCredit.Handled(id, action));
        return mails;
    }

    @Test
    public void threeMailsPayOneMinute() {
        MailCredit.Result plan = MailCredit.plan(trashed("a", "b", "c"),
                Collections.<String>emptyList(), 0);
        assertEquals(1, plan.minutes);
        assertEquals(3, plan.countedMails);
        assertEquals(ids("a", "b", "c"), plan.doneIds);
    }

    @Test
    public void twoMailsAreNotAWholeMinute() {
        assertEquals(0, MailCredit.plan(trashed("a", "b"), null, 0).minutes);
    }

    @Test
    public void sixMailsPayTwoMinutes() {
        assertEquals(2, MailCredit.plan(trashed("a", "b", "c", "d", "e", "f"), null, 0).minutes);
    }

    @Test
    public void twentyMailsPaySixMinutes() {
        List<String> many = new ArrayList<>();
        for (int index = 0; index < 20; index++) many.add("m" + index);
        assertEquals(6, MailCredit.plan(trashed(many.toArray(new String[0])), null, 0).minutes);
    }

    @Test
    public void dayStopsAtTenMinutes() {
        MailCredit.Result plan = MailCredit.plan(trashed("a", "b", "c", "d", "e", "f"), null, 8);
        assertEquals(2, plan.minutes);
    }

    @Test
    public void nothingPaysOnceTenMinutesAreReached() {
        MailCredit.Result plan = MailCredit.plan(trashed("a", "b", "c", "d", "e", "f"), null, 10);
        assertEquals(0, plan.minutes);
    }

    @Test
    public void aBrokenCounterPaysNothing() {
        assertEquals(0, MailCredit.plan(trashed("a", "b", "c", "d", "e", "f", "g", "h", "i"),
                null, 25).minutes);
    }

    @Test
    public void aNegativeCounterCountsAsZero() {
        assertEquals(1, MailCredit.plan(trashed("a", "b", "c"), null, -4).minutes);
    }

    @Test
    public void aMailThatPaidTodayPaysNothingAgain() {
        MailCredit.Result plan = MailCredit.plan(trashed("a", "b"), ids("a"), 1);
        assertEquals(0, plan.minutes);
        assertEquals(1, plan.countedMails);
        assertEquals(ids("a", "b"), plan.doneIds);
    }

    @Test
    public void theSameMailTwiceInOneRunCountsOnce() {
        MailCredit.Result plan = MailCredit.plan(trashed("a", "a", "b"), null, 0);
        assertEquals(2, plan.countedMails);
        assertEquals(0, plan.minutes);
        assertEquals(ids("a", "b"), plan.doneIds);
    }

    @Test
    public void emptyOrMissingListsAreSafe() {
        MailCredit.Result plan = MailCredit.plan(null, null, 0);
        assertEquals(0, plan.minutes);
        assertEquals(0, plan.countedMails);
        assertTrue(plan.doneIds.isEmpty());
        assertEquals(0, MailCredit.plan(Collections.<MailCredit.Handled>emptyList(),
                Collections.<String>emptyList(), 3).minutes);
    }

    @Test
    public void emptyIdsAreIgnored() {
        MailCredit.Result plan = MailCredit.plan(trashed("", "a", null), ids(""), 0);
        assertEquals(1, plan.countedMails);
        assertFalse(plan.doneIds.contains(""));
    }

    @Test
    public void savedIdsKeepTheNewest() {
        List<String> done = new ArrayList<>();
        for (int index = 0; index < MailCredit.MAX_REMEMBERED; index++) done.add("old" + index);
        MailCredit.Result plan = MailCredit.plan(trashed("new1", "new2"), done, 0);
        assertEquals(MailCredit.MAX_REMEMBERED, plan.doneIds.size());
        assertEquals("new2", plan.doneIds.get(plan.doneIds.size() - 1));
        assertFalse(plan.doneIds.contains("old0"));
        assertTrue(plan.doneIds.contains("old2"));
    }

    /* ------------------------------------------------ keep does not count */

    @Test
    public void onlyTrashAndArchivePay() {
        assertTrue(MailCredit.pays(MailCredit.TRASH));
        assertTrue(MailCredit.pays(MailCredit.ARCHIVE));
        assertFalse(MailCredit.pays(MailCredit.KEEP));
        assertFalse(MailCredit.pays(""));
        assertFalse(MailCredit.pays(null));
    }

    @Test
    public void keptMailsPayNothing() {
        MailCredit.Result plan = MailCredit.plan(handled(MailCredit.KEEP, "a", "b", "c"), null, 0);
        assertEquals(0, plan.minutes);
        assertEquals(0, plan.countedMails);
        assertTrue(plan.doneIds.isEmpty());
    }

    @Test
    public void archivedAndTrashedMailsPayKeptOnesDoNot() {
        List<MailCredit.Handled> run = new ArrayList<>();
        run.add(new MailCredit.Handled("a", MailCredit.TRASH));
        run.add(new MailCredit.Handled("b", MailCredit.KEEP));
        run.add(new MailCredit.Handled("c", MailCredit.ARCHIVE));
        MailCredit.Result plan = MailCredit.plan(run, null, 0);
        assertEquals(2, plan.countedMails);
        assertEquals(ids("a", "c"), plan.doneIds);
        assertEquals(0, plan.minutes);
    }

    @Test
    public void keptMailsDoNotEatTheDailyCap() {
        List<MailCredit.Handled> run = handled(MailCredit.KEEP, "k1", "k2", "k3", "k4");
        run.addAll(trashed("a", "b", "c", "d", "e", "f"));
        MailCredit.Result plan = MailCredit.plan(run, null, 8);
        assertEquals(2, plan.minutes);
        assertFalse(plan.doneIds.contains("k1"));
    }

    @Test
    public void aKeptMailCanStillPayLater() {
        MailCredit.Result kept = MailCredit.plan(handled(MailCredit.KEEP, "a"), null, 0);
        assertTrue(kept.doneIds.isEmpty());
        MailCredit.Result later = MailCredit.plan(trashed("a"), kept.doneIds, 0);
        assertEquals(1, later.countedMails);
        assertEquals(ids("a"), later.doneIds);
    }

    @Test
    public void aNullMailInTheRunIsSkipped() {
        List<MailCredit.Handled> run = new ArrayList<>();
        run.add(null);
        run.add(new MailCredit.Handled("a", MailCredit.TRASH));
        assertEquals(1, MailCredit.plan(run, null, 0).countedMails);
    }
}
