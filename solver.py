from ortools.sat.python import cp_model


DRAW_DISPLAY_LIMIT = 50
SEARCH_SECONDS = 15


class DrawCounter(cp_model.CpSolverSolutionCallback):
    def __init__(self, assignment, team_count):
        super().__init__()
        self.assignment = assignment
        self.team_count = team_count
        self.count = 0
        self.draws = []

    def on_solution_callback(self):
        self.count += 1
        if len(self.draws) >= DRAW_DISPLAY_LIMIT:
            return
        teams = [[] for _ in range(self.team_count)]
        for player, row in enumerate(self.assignment):
            team = next(i for i, variable in enumerate(row) if self.boolean_value(variable))
            teams[team].append(player)
        self.draws.append(teams)


def solve(player_count, groups, pairs):
    team_count = 10
    model = cp_model.CpModel()
    assignment = [
        [model.new_bool_var(f"player_{player}_team_{team}") for team in range(team_count)]
        for player in range(player_count)
    ]
    for row in assignment:
        model.add_exactly_one(row)
    for members, low, high in groups:
        for team in range(team_count):
            total = sum(assignment[player][team] for player in members)
            model.add_linear_constraint(total, low, high)
    for a, b, relation in pairs:
        for team in range(team_count):
            if relation == "same":
                model.add(assignment[a][team] == assignment[b][team])
            else:
                model.add(assignment[a][team] + assignment[b][team] <= 1)

    anchors = next((members for members, lo, hi in groups if lo == hi == 1), None)
    if anchors is not None:
        for team, player in enumerate(anchors):
            model.add(assignment[player][team] == 1)
    else:
        # Order teams by the index of their earliest player. Empty teams go last.
        first = []
        for team in range(team_count):
            earliest = model.new_int_var(0, player_count, f"first_{team}")
            model.add_min_equality(earliest, [
                player_count + (player - player_count) * assignment[player][team]
                for player in range(player_count)
            ])
            first.append(earliest)
        for earlier, later in zip(first, first[1:]):
            model.add(earlier <= later)

    solver = cp_model.CpSolver()
    # Single-worker enumeration visits each canonical draw once.
    solver.parameters.enumerate_all_solutions = True
    solver.parameters.num_search_workers = 1
    solver.parameters.max_time_in_seconds = SEARCH_SECONDS
    counter = DrawCounter(assignment, team_count)
    result = solver.solve(model, counter)
    if result == cp_model.MODEL_INVALID:
        raise ValueError("The solver could not run this model: " + model.validate())
    return {
        "draws": counter.draws,
        "count": counter.count,
        "complete": result in (cp_model.OPTIMAL, cp_model.INFEASIBLE),
    }
