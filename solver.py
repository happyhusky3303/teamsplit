import os
import time

from ortools.sat.python import cp_model


def solve(player_count, groups, pairs, requested):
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
    solver.parameters.num_search_workers = min(8, os.cpu_count() or 1)
    deadline = time.monotonic() + 15
    draws = []
    status = "limit"
    while len(draws) < requested:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        solver.parameters.max_time_in_seconds = remaining
        result = solver.solve(model)
        if result == cp_model.INFEASIBLE:
            status = "exhausted" if draws else "infeasible"
            break
        if result == cp_model.MODEL_INVALID:
            raise ValueError("The solver could not run this model: " + model.validate())
        if result not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            break
        teams = [[] for _ in range(team_count)]
        selected = []
        for player, row in enumerate(assignment):
            team = next(i for i, variable in enumerate(row) if solver.boolean_value(variable))
            teams[team].append(player)
            selected.append(row[team])
        draws.append(teams)
        model.add(sum(selected) <= player_count - 1)
    if len(draws) == requested:
        status = "complete"
    return {"draws": draws, "status": status}
