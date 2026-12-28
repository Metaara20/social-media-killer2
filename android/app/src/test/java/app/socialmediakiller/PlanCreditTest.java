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
 * The Daily Plan credit rule: one confirmed task pays the bonus (default 3),
 * at most 15 minutes a day, and the same task never pays twice.
 */
public class PlanCreditTest {

    private static List<String> ids(String... values) {
        return new ArrayList<>(Arrays.asList(values));
    }

    @Test
    public void oneConfirmedTaskPaysTheBonus() {
        PlanCredit.Result result = PlanCredit.plan("task-1", Collections.emptyList(), 0, 3, 15);
        assertEquals(3, result.minutes);
        assertTrue(result.paidIds.contains("task-1"));
    }

    @Test
    public void theSameTaskNeverPaysTwice() {
        PlanCredit.Result first = PlanCredit.plan("task-1", Collections.emptyList(), 0, 3, 15);
        PlanCredit.Result second = PlanCredit.plan("task-1", first.paidIds, first.minutes, 3, 15);
        assertEquals(0, second.minutes);
        assertEquals(1, second.paidIds.size());
    }

    @Test
    public void theDailyCapStopsFurtherMinutes() {
        List<String> paid = ids("a", "b", "c", "d");
        // 12 minutes already paid today; one more task would be 15.
        PlanCredit.Result fifth = PlanCredit.plan("e", paid, 12, 3, 15);
        assertEquals(3, fifth.minutes);
        // 15 reached: the next confirmed task pays nothing.
        PlanCredit.Result sixth = PlanCredit.plan("f", fifth.paidIds, 15, 3, 15);
        assertEquals(0, sixth.minutes);
        assertTrue(sixth.paidIds.contains("f"));
    }

    @Test
    public void theCapTrimsTheLastTaskAndZeroBonusPaysNothing() {
        PlanCredit.Result trimmed = PlanCredit.plan("x", Collections.emptyList(), 14, 3, 15);
        assertEquals(1, trimmed.minutes);
        PlanCredit.Result off = PlanCredit.plan("y", Collections.emptyList(), 0, 0, 15);
        assertEquals(0, off.minutes);
        assertTrue(off.paidIds.contains("y"));
    }

    @Test
    public void anEmptyIdPaysNothingAndUnknownIdsAreIgnored() {
        PlanCredit.Result empty = PlanCredit.plan("  ", ids("a", ""), 0, 3, 15);
        assertEquals(0, empty.minutes);
        assertFalse(empty.paidIds.contains(""));
        assertTrue(empty.paidIds.contains("a"));
    }
}
