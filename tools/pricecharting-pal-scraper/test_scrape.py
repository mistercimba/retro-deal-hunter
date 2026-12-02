#!/usr/bin/env python3
import importlib.util
import unittest
from pathlib import Path

SCRAPER = Path(__file__).with_name("scrape.py")
SPEC = importlib.util.spec_from_file_location("pricecharting_pal_scrape", SCRAPER)
MODULE = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(MODULE)


class PriceChartingPalScraperTests(unittest.TestCase):
    def test_platform_scope_is_pal_and_excludes_psp(self):
        self.assertEqual(MODULE.PLATFORMS["PS2"], "pal-playstation-2")
        self.assertEqual(MODULE.PLATFORMS["GameCube"], "pal-gamecube")
        self.assertNotIn("PSP", MODULE.PLATFORMS)

    def test_parse_price(self):
        self.assertEqual(MODULE.parse_price("$1,234.56"), 1234.56)
        self.assertEqual(MODULE.parse_price("US$ 42.10"), 42.10)
        self.assertIsNone(MODULE.parse_price(""))
        self.assertIsNone(MODULE.parse_price("N/A"))

    def test_expected_total_from_english_and_portuguese(self):
        self.assertEqual(
            MODULE.expected_total_from_text("Prices for all 3,289 PAL PS2 Games"),
            3289,
        )
        self.assertEqual(
            MODULE.expected_total_from_text("Preços de todos 3289 os jogos"),
            3289,
        )

    def test_parse_catalog_html_filters_non_pal_rows(self):
        html = """
        <table id="games_table"><tbody>
          <tr>
            <td class="title"><a href="/game/pal-playstation-2/suikoden-v">Suikoden V</a></td>
            <td class="used_price">$42.00</td>
            <td class="cib_price">$78.55</td>
            <td class="new_price">$150.00</td>
          </tr>
          <tr>
            <td class="title"><a href="/game/pal-playstation-2/eggo-mania">Eggo &amp; Mania</a></td>
            <td class="used_price"></td>
            <td class="cib_price">$4.65</td>
            <td class="new_price">$20.28</td>
          </tr>
          <tr>
            <td class="title"><a href="/game/playstation-2/not-pal">Wrong Region</a></td>
            <td class="used_price">$1.00</td>
            <td class="cib_price">$2.00</td>
            <td class="new_price">$3.00</td>
          </tr>
        </tbody></table>
        """
        games = MODULE.parse_catalog_html(html, "PS2", scraped_at="2026-09-04T00:00:00Z")
        self.assertEqual(len(games), 2)
        self.assertEqual(games[0]["title"], "Suikoden V")
        self.assertEqual(games[0]["pricechartingSlug"], "suikoden-v")
        self.assertEqual(games[0]["looseUsd"], 42.00)
        self.assertEqual(games[0]["cibUsd"], 78.55)
        self.assertEqual(games[0]["newUsd"], 150.00)
        self.assertEqual(games[0]["region"], "PAL")
        self.assertEqual(games[1]["title"], "Eggo & Mania")
        self.assertIsNone(games[1]["looseUsd"])

    def test_duplicate_product_url_is_deduplicated(self):
        html = """
        <table id="games_table"><tbody>
          <tr>
            <td class="title"><a href="/game/pal-gamecube/resident-evil-4">Resident Evil 4</a></td>
            <td class="used_price">$10</td><td class="cib_price">$20</td><td class="new_price">$30</td>
          </tr>
          <tr>
            <td class="title"><a href="/game/pal-gamecube/resident-evil-4">Resident Evil 4 duplicate</a></td>
            <td class="used_price">$11</td><td class="cib_price">$21</td><td class="new_price">$31</td>
          </tr>
        </tbody></table>
        """
        games = MODULE.parse_catalog_html(html, "GameCube", scraped_at="x")
        self.assertEqual(len(games), 1)
        self.assertEqual(games[0]["title"], "Resident Evil 4")


    def test_platform_retries_after_a_timeout(self):
        calls, waits = [], []

        def flaky(driver, platform, **kwargs):
            calls.append(platform)
            if len(calls) < 3:
                raise TimeoutError("games_table did not load")
            return ["ok"], {"platform": platform}

        games, meta = MODULE.scrape_platform_with_retries(
            None, "Wii U", scrape=flaky, sleep=waits.append, log=lambda *a, **k: None
        )
        self.assertEqual(games, ["ok"])
        self.assertEqual(len(calls), 3)
        self.assertEqual(waits, [15, 45])

    def test_platform_gives_up_after_the_last_attempt(self):
        def broken(driver, platform, **kwargs):
            raise TimeoutError("still down")

        with self.assertRaises(TimeoutError):
            MODULE.scrape_platform_with_retries(
                None, "Wii U", scrape=broken, sleep=lambda s: None, log=lambda *a, **k: None
            )

    def test_platform_retries_when_lazy_load_stalls(self):
        results = [
            (["a"], {"complete": False, "loadedRows": 1050, "expectedTotal": 1480}),
            (["a", "b"], {"complete": True, "loadedRows": 1480, "expectedTotal": 1480}),
        ]
        games, meta = MODULE.scrape_platform_with_retries(
            None, "Wii", scrape=lambda d, p, **k: results.pop(0), sleep=lambda s: None, log=lambda *a, **k: None
        )
        self.assertTrue(meta["complete"])
        self.assertEqual(games, ["a", "b"])

    def test_last_attempt_returns_partial_for_the_build_step_to_reject(self):
        partial = (["a"], {"complete": False, "loadedRows": 1, "expectedTotal": 2})
        games, meta = MODULE.scrape_platform_with_retries(
            None, "Wii", scrape=lambda d, p, **k: partial, sleep=lambda s: None, log=lambda *a, **k: None
        )
        self.assertFalse(meta["complete"])

if __name__ == "__main__":
    unittest.main()
