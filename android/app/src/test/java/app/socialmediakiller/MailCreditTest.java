package app.socialmediakiller;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.junit.Test;

/** The mail credit rule: 20 s per mail, whole minutes, ten a day, none twice. */
public class MailCreditTest {

    private static List<String> ids(String... values) {
        return new ArrayList<>(Arrays.asList(values));
    }

    @Test
    public void threeMailsPayOneMinute() {
        MailCredit.Result plan = MailCredit.plan(ids("a", "b", "c"),
                Collections.<String>emptyList(), 0);
        assertEquals(1, plan.minutes);
        assertEquals(3, plan.countedMails);
        assertEquals(ids("a", "b", "c"), plan.doneIds);
    }

    @Test
    public void twoMailsAreNotAWholeMinute() {
        assertEquals(0, MailCredit.plan(ids("a", "b"), null, 0).minutes);
    }

    @Test
    public void sixMailsPayTwoMinutes() {
        assertEquals(2, MailCredit.plan(ids("a", "b", "c", "d", "e", "f"), null, 0).minutes);
    }

    @Test
    public void twentyMailsPaySixMinutes() {
        List<String> many = new ArrayList<>();
        for (int index = 0; index < 20; index++) many.add("m" + index);
        assertEquals(6, MailCredit.plan(many, null, 0).minutes);
    }

    @Test
    public void dayStopsAtTenMinutes() {
        MailCredit.Result plan = MailCredit.plan(ids("a", "b", "c", "d", "e", "f"), null, 8);
        assertEquals(2, plan.minutes);
    }

    @Test
    public void nothingPaysOnceTenMinutesAreReached() {
        MailCredit.Result plan = MailCredit.plan(ids("a", "b", "c", "d", "e", "f"), null, 10);
        assertEquals(0, plan.minutes);
    }

    @Test
    public void aBrokenCounterPaysNothing() {
        assertEquals(0, MailCredit.plan(ids("a", "b", "c", "d", "e", "f", "g", "h", "i"),
                null, 25).minutes);
    }

    @Test
    public void aNegativeCounterCountsAsZero() {
        assertEquals(1, MailCredit.plan(ids("a", "b", "c"), null, -4).minutes);
    }

    @Test
    public void aMailThatPaidTodayPaysNothingAgain() {
        MailCredit.Result plan = MailCredit.plan(ids("a", "b"), ids("a"), 1);
        assertEquals(0, plan.minutes);
        assertEquals(1, plan.countedMails);
        assertEquals(ids("a", "b"), plan.doneIds);
    }

    @Test
    public void theSameMailTwiceInOneRunCountsOnce() {
        MailCredit.Result plan = MailCredit.plan(ids("a", "a", "b"), null, 0);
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
        assertEquals(0, MailCredit.plan(Collections.<String>emptyList(),
                Collections.<String>emptyList(), 3).minutes);
    }

    @Test
    public void emptyIdsAreIgnored() {
        MailCredit.Result plan = MailCredit.plan(ids("", "a", null), ids(""), 0);
        assertEquals(1, plan.countedMails);
        assertFalse(plan.doneIds.contains(""));
    }

    @Test
    public void savedIdsKeepTheNewest() {
        List<String> done = new ArrayList<>();
        for (int index = 0; index < MailCredit.MAX_REMEMBERED; index++) done.add("old" + index);
        MailCredit.Result plan = MailCredit.plan(ids("new1", "new2"), done, 0);
        assertEquals(MailCredit.MAX_REMEMBERED, plan.doneIds.size());
        assertEquals("new2", plan.doneIds.get(plan.doneIds.size() - 1));
        assertFalse(plan.doneIds.contains("old0"));
        assertTrue(plan.doneIds.contains("old2"));
    }
}
