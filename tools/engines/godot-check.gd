extends SceneTree
func meshes(n, out=[]):
	if n is MeshInstance3D: out.append(n)
	for c in n.get_children(): meshes(c, out)
	return out
func find(n, t):
	if n.is_class(t): return n
	for c in n.get_children():
		var f = find(c, t)
		if f: return f
	return null
func _init(): run()
func run():
	var stage = Node3D.new(); root.add_child(stage)
	for who in ["cap", "inn"]:
		var c = load("res://%s/character.glb" % who).instantiate(); stage.add_child(c)
		var ap = find(c, "AnimationPlayer"); var sk = find(c, "Skeleton3D")
		var names = []
		for a in ap.get_animation_list(): names.append("%s %.2fs loop=%d" % [a, ap.get_animation(a).length, ap.get_animation(a).loop_mode])
		print(who, " bones=", sk.get_bone_count(), " ", names)
		for g in ["weapon", "shield"]:
			if not ResourceLoader.exists("res://%s/%s.glb" % [who, g]): continue
			var own = null
			for m in meshes(c, []): if m.name == g + "_model": own = m
			var at = BoneAttachment3D.new(); sk.add_child(at); at.bone_name = g
			var file = load("res://%s/%s.glb" % [who, g]).instantiate(); at.add_child(file)
			var swapped = meshes(file, [])[0]
			var worst = 0.0; var moved = 0.0; var first = null
			for a in ap.get_animation_list():
				ap.play(a)
				for i in 5:
					ap.seek(ap.get_animation(a).length * i / 5.0, true)
					await process_frame
					var A = []; var B = []
					for i2 in own.mesh.get_surface_count():
						for v in own.mesh.surface_get_arrays(i2)[0]: A.append(own.global_transform * v)
					for i2 in swapped.mesh.get_surface_count():
						for v in swapped.mesh.surface_get_arrays(i2)[0]: B.append(swapped.global_transform * v)
					for k in range(0, A.size(), 11):
						var best = 9.0
						for w in B: best = min(best, A[k].distance_to(w))
						worst = max(worst, best)
					var va = own.mesh.surface_get_arrays(0)[0]
					var p = own.global_transform * va[0]
					if first == null: first = p
					moved = max(moved, p.distance_to(first))
			print("  ", g, ": furthest from own gear ", snapped(worst * 1000, .01), " mm, moved ", snapped(moved, .01), " m, vertices ", own.mesh.surface_get_arrays(0)[0].size(), "/", swapped.mesh.surface_get_arrays(0)[0].size())
	quit()
