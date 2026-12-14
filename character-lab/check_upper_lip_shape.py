import math
import unittest

from upper_lip_shape import edge_lift


class UpperLipShapeTests(unittest.TestCase):
    edge = (0, 6.2486, 1.4739)
    border = (0, 6.3052, 1.4565)
    width = .16

    def lift(self, point, weight=1):
        return edge_lift(point, self.edge, self.border, self.width, weight)

    def test_bound_and_support(self):
        for height in range(-20, 30):
            for lateral in range(-20, 21):
                value = self.lift((lateral * .01, self.edge[1] + height * .005, self.edge[2]))
                self.assertTrue(0 <= value <= .001)
        self.assertEqual(self.lift(self.border), 0)
        self.assertEqual(self.lift((self.width, self.edge[1], self.edge[2])), 0)
        self.assertEqual(self.lift((0, self.edge[1], 1.40)), 0)
        self.assertEqual(self.lift(self.edge, 0), 0)

    def test_symmetric_and_identity_local(self):
        point = (.04, 6.262, 1.4783)
        self.assertEqual(self.lift(point), self.lift((-point[0], *point[1:])))
        factor = 1.2
        offset = (0, .7, -.2)
        transform = lambda values: tuple(value * factor + offset[index] for index, value in enumerate(values))
        transformed = edge_lift(transform(point), transform(self.edge), transform(self.border), self.width * factor, 1)
        self.assertAlmostEqual(self.lift(point), transformed, places=12)

    def test_front_trough_receives_more_than_edge(self):
        self.assertGreater(self.lift((0, 6.262, 1.4783)), self.lift(self.edge))
        self.assertGreater(self.lift(self.edge), .0006)

    def test_invalid_landmarks(self):
        with self.assertRaises(ValueError):
            edge_lift(self.edge, self.edge, self.edge, self.width, 1)
        with self.assertRaises(ValueError):
            self.lift((math.nan, 0, 0))


if __name__ == '__main__':
    unittest.main()
