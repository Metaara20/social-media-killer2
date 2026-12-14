package app.socialmediakiller;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/**
 * The series rule: a day counts at or under its own limit, borrowed minutes do
 * not count, and midnight either adds a day or starts again at zero.
 */
public class StreakRuleTest {

    /* ------------------------------------------------------------ the day */

    @Test
    public void aDayUnderItsLimitCounts() {
        assertTrue(StreakRule.underLimit(30, 60, 0));
        assertTrue(StreakRule.underLimit(0, 60, 0));
    }

    @Test
    public void usingTheLimitUpExactlyStillCounts() {
        // The old `left > 0` test broke the series for everyone who used the
        // last minute of the day.
        assertTrue(StreakRule.underLimit(60, 60, 0));
        assertFalse(StreakRule.underLimit(61, 60, 0));
    }

    @Test
    public void borrowedMinutesDoNotCarryADay() {
        // 75 allowed, 15 of them borrowed: the own limit is 60.
        assertTrue(StreakRule.underLimit(60, 75, 15));
        assertFalse(StreakRule.underLimit(61, 75, 15));
    }

    @Test
    public void aDayThatWasAllBorrowedNeedsNoUse() {
        assertTrue(StreakRule.underLimit(0, 15, 15));
        assertFalse(StreakRule.underLimit(1, 15, 15));
    }

    @Test
    public void anEmptyDayCounts() {
        assertTrue(StreakRule.underLimit(0, 0, 0));
        assertFalse(StreakRule.underLimit(1, 0, 0));
    }

    @Test
    public void brokenCountersNeverMakeADayGoodByAccident() {
        // Negative minutes are not a way around the limit.
        assertTrue(StreakRule.underLimit(-5, 60, 0));
        assertTrue(StreakRule.underLimit(0, -10, 0));
        assertFalse(StreakRule.underLimit(1, -10, 0));
        // Borrowing more than the day allowed leaves nothing of its own.
        assertFalse(StreakRule.underLimit(1, 10, 40));
        assertTrue(StreakRule.underLimit(0, 10, 40));
    }

    @Test
    public void aDayOverTheLimitIsOver() {
        assertFalse(StreakRule.underLimit(95, 60, 0));
    }

    /* --------------------------------------------------------- midnight */

    @Test
    public void aGoodDayAddsOne() {
        StreakRule.Result next = StreakRule.nextDay(true, 4, 7);
        assertEquals(5, next.count);
        assertEquals(7, next.best);
    }

    @Test
    public void aBadDayStartsAgainAtZero() {
        StreakRule.Result next = StreakRule.nextDay(false, 4, 7);
        assertEquals(0, next.count);
        assertEquals(7, next.best);
    }

    @Test
    public void theBestSeriesGrowsWithANewRecord() {
        StreakRule.Result next = StreakRule.nextDay(true, 7, 7);
        assertEquals(8, next.count);
        assertEquals(8, next.best);
    }

    @Test
    public void theFirstGoodDayIsOne() {
        StreakRule.Result next = StreakRule.nextDay(true, 0, 0);
        assertEquals(1, next.count);
        assertEquals(1, next.best);
    }

    @Test
    public void theFirstBadDayLeavesTheBestAlone() {
        StreakRule.Result next = StreakRule.nextDay(false, 0, 3);
        assertEquals(0, next.count);
        assertEquals(3, next.best);
    }

    @Test
    public void brokenCountersCannotProduceANegativeSeries() {
        StreakRule.Result next = StreakRule.nextDay(true, -6, -2);
        assertEquals(1, next.count);
        assertEquals(1, next.best);
        assertEquals(0, StreakRule.nextDay(false, -6, -2).count);
    }
}
